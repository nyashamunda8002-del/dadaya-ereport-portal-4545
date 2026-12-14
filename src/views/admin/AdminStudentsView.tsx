import React, { useState, useEffect } from 'react';
import dataService from '../../services/dataService';
import { Student, SchoolClass } from '../../types';
import {
  Plus,
  Search,
  Filter,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
  KeyRound,
  CheckCircle,
  XCircle,
  X,
  Award,
  AlertTriangle,
  FileDown,
  UserPlus,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface AdminStudentsViewProps {
  onOpenReportCard: (studentId: string) => void;
}

export const AdminStudentsView: React.FC<AdminStudentsViewProps> = ({ onOpenReportCard }) => {
  const classes = dataService.getClasses();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedClassFilter, setSelectedClassFilter] = useState('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('all');

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = useState<Student | null>(null);
  const [isClearAllModalOpen, setIsClearAllModalOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [, setRefreshCount] = useState(0);

  useEffect(() => {
    return dataService.subscribe(() => setRefreshCount((c) => c + 1));
  }, []);

  const [isAddSectionOpen, setIsAddSectionOpen] = useState(true);
  const [quickAddError, setQuickAddError] = useState<string | null>(null);
  const [quickPasswordTouched, setQuickPasswordTouched] = useState(false);
  const [quickIdTouched, setQuickIdTouched] = useState(false);
  const [showQuickPassword, setShowQuickPassword] = useState(false);

  const defaultClassId = classes[0]?.id || 'form-1-red';
  const [quickForm, setQuickForm] = useState(() => ({
    id: dataService.getNextStudentIdForClass(defaultClassId),
    name: '',
    surname: '',
    classId: defaultClassId,
    password: '',
    gender: 'Male' as 'Male' | 'Female',
    guardianName: '',
    guardianPhone: '',
    status: 'Active' as 'Active' | 'Inactive' | 'Transferred',
  }));

  const [formData, setFormData] = useState({
    id: '',
    name: '',
    surname: '',
    classId: defaultClassId,
    password: '',
    gender: 'Male' as 'Male' | 'Female',
    guardianName: '',
    guardianPhone: '',
    status: 'Active' as 'Active' | 'Inactive' | 'Transferred',
  });

  const students = dataService.getStudents({
    classId: selectedClassFilter,
    status: selectedStatusFilter,
    search: searchTerm,
  });

  const handleQuickFieldChange = (
    field: 'name' | 'surname' | 'classId' | 'id' | 'password' | 'gender' | 'guardianName' | 'guardianPhone' | 'status',
    value: string
  ) => {
    setQuickAddError(null);
    setQuickForm((prev) => {
      const next = { ...prev, [field]: value };

      if (field === 'classId' && !quickIdTouched) {
        next.id = dataService.getNextStudentIdForClass(value);
      }

      if (field === 'id') {
        setQuickIdTouched(value.trim() !== '');
      }

      if (field === 'password') {
        setQuickPasswordTouched(value.trim() !== '');
      } else if ((field === 'name' || field === 'classId' || field === 'id') && !quickPasswordTouched) {
        next.password = dataService.generateStudentPassword(next.name, next.id);
      }

      return next;
    });
  };

  const handleQuickAddStudent = (e: React.FormEvent) => {
    e.preventDefault();
    setQuickAddError(null);

    const cleanName = quickForm.name.trim();
    const cleanSurname = quickForm.surname.trim();
    const cleanId = quickForm.id.trim().toUpperCase();

    if (!cleanName || !cleanSurname) {
      setQuickAddError('Please enter both the student first name and surname.');
      return;
    }

    if (!cleanId) {
      setQuickAddError('Please provide a valid Student ID (e.g. DHS118).');
      return;
    }

    if (dataService.getStudentById(cleanId)) {
      setQuickAddError(`Student ID "${cleanId}" is already assigned. Please choose another ID.`);
      return;
    }

    const selectedCls = classes.find((c) => c.id === quickForm.classId);
    const className = selectedCls ? selectedCls.name : 'Lower Six Sciences';
    const cleanPassword =
      quickForm.password.trim() || dataService.generateStudentPassword(cleanName, cleanId);

    const added = dataService.addStudent(
      {
        id: cleanId,
        name: cleanName,
        surname: cleanSurname,
        classId: quickForm.classId,
        className,
        password: cleanPassword,
        gender: quickForm.gender,
        guardianName: quickForm.guardianName.trim(),
        guardianPhone: quickForm.guardianPhone.trim(),
        status: quickForm.status,
      },
      'Administrator',
      'admin'
    );

    const nextSuggestedId = dataService.getNextStudentIdForClass(quickForm.classId);
    setQuickForm({
      id: nextSuggestedId,
      name: '',
      surname: '',
      classId: quickForm.classId,
      password: '',
      gender: 'Male',
      guardianName: '',
      guardianPhone: '',
      status: 'Active',
    });
    setQuickIdTouched(false);
    setQuickPasswordTouched(false);

    setNotification(
      `Enrolled ${added.name} ${added.surname} (${added.id}) into ${added.className}. Portal password: ${added.password}`
    );
    setTimeout(() => setNotification(null), 5000);
  };

  const handleOpenAdd = () => {
    setIsAddSectionOpen(true);
    setQuickAddError(null);
    const nextId = dataService.getNextStudentIdForClass(quickForm.classId);
    setQuickForm((prev) => ({
      ...prev,
      id: nextId,
      password: prev.name ? dataService.generateStudentPassword(prev.name, nextId) : '',
    }));
    setQuickIdTouched(false);
    setQuickPasswordTouched(false);
  };

  const handleOpenEdit = (st: Student) => {
    setEditingStudent(st);
    setFormData({
      id: st.id,
      name: st.name,
      surname: st.surname,
      classId: st.classId,
      password: st.password || '',
      gender: st.gender || 'Male',
      guardianName: st.guardianName || '',
      guardianPhone: st.guardianPhone || '',
      status: st.status,
    });
    setShowModalPassword(false);
    setIsAddModalOpen(true);
  };

  const handleSaveStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.surname.trim()) {
      return;
    }

    const selectedCls = classes.find((c) => c.id === formData.classId);
    const className = selectedCls ? selectedCls.name : 'Form 1 Red';
    const cleanPassword = formData.password.trim();

    if (editingStudent) {
      dataService.updateStudent(editingStudent.id, {
        id: formData.id.trim().toUpperCase(),
        name: formData.name.trim(),
        surname: formData.surname.trim(),
        classId: formData.classId,
        className,
        ...(cleanPassword ? { password: cleanPassword } : {}),
        gender: formData.gender,
        guardianName: formData.guardianName,
        guardianPhone: formData.guardianPhone,
        status: formData.status,
      });
    } else {
      dataService.addStudent({
        id: formData.id.trim(),
        name: formData.name.trim(),
        surname: formData.surname.trim(),
        classId: formData.classId,
        className,
        password: cleanPassword,
        gender: formData.gender,
        guardianName: formData.guardianName,
        guardianPhone: formData.guardianPhone,
        status: formData.status,
      });
    }

    setIsAddModalOpen(false);
  };

  const handleConfirmDelete = (soft = true) => {
    if (!deletingStudent) return;
    dataService.deleteStudent(deletingStudent.id, soft);
    setDeletingStudent(null);
  };

  const handleClearAllLearners = async () => {
    setIsClearingAll(true);
    const { deletedCount } = await dataService.clearAllStudents('Administrator');
    setIsClearingAll(false);
    setIsClearAllModalOpen(false);
    setNotification(
      `Removed all learner records (${deletedCount} learner${deletedCount === 1 ? '' : 's'} cleared).`
    );
    setTimeout(() => setNotification(null), 4000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082B63] tracking-tight">
            Student Management
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Official candidate academic enrollment, form streams, and registry records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setClearConfirmText('');
              setIsClearAllModalOpen(true);
            }}
            disabled={dataService.getStudents().length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear All Learners</span>
          </button>
          <a
            href="/assets/aistudio/Lower6_Student_Register_Updated_029dc6d0.pdf"
            download="Lower6_Student_Register_Updated.pdf"
            className="flex items-center gap-2 px-3.5 py-2 bg-white hover:bg-slate-50 text-[#082B63] border border-slate-200 rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            title="Download official PDF register of all enrolled students"
          >
            <FileDown className="w-4 h-4 text-[#1557B0]" />
            <span>Download Register (PDF)</span>
          </a>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer active:scale-[0.99]"
          >
            <Plus className="w-4 h-4" />
            <span>Enroll Student</span>
          </button>
        </div>
      </div>

      {notification && (
        <div className="p-3 bg-blue-50 border border-blue-200 text-[#082B63] text-xs sm:text-sm rounded-xl flex items-center gap-2 shadow-xs">
          <CheckCircle className="w-4 h-4 text-[#1557B0] shrink-0" />
          <span className="font-medium">{notification}</span>
        </div>
      )}

      {/* Dedicated Add New Student Section */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 sm:px-5 bg-gradient-to-r from-[#082B63] to-[#1557B0] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-5 h-5 text-blue-200 shrink-0" />
            <div>
              <h2 className="font-bold text-sm sm:text-base leading-tight">Add New Student</h2>
              <p className="text-[11px] text-blue-100">
                Register a candidate with an official School ID and student portal password.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsAddSectionOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            <span>{isAddSectionOpen ? 'Hide Form' : 'Open Form'}</span>
            {isAddSectionOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {isAddSectionOpen && (
          <form onSubmit={handleQuickAddStudent} className="p-4 sm:p-5 space-y-4 text-xs sm:text-sm">
            {quickAddError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span className="font-medium">{quickAddError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  First Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Liberty"
                  value={quickForm.name}
                  onChange={(e) => handleQuickFieldChange('name', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Surname *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Chibaya"
                  value={quickForm.surname}
                  onChange={(e) => handleQuickFieldChange('surname', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Class Stream *
                </label>
                <select
                  value={quickForm.classId}
                  onChange={(e) => handleQuickFieldChange('classId', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-medium focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  School ID *
                </label>
                <input
                  type="text"
                  required
                  value={quickForm.id}
                  onChange={(e) => handleQuickFieldChange('id', e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold text-[#082B63] uppercase focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Portal Password
                </label>
                <div className="relative">
                  <input
                    type={showQuickPassword ? 'text' : 'password'}
                    placeholder="Auto: firstname@id"
                    value={quickForm.password}
                    onChange={(e) => handleQuickFieldChange('password', e.target.value)}
                    className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-200 font-mono text-xs focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={() => setShowQuickPassword((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Toggle password visibility"
                  >
                    {showQuickPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Gender
                </label>
                <select
                  value={quickForm.gender}
                  onChange={(e) => handleQuickFieldChange('gender', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Guardian Name
                </label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={quickForm.guardianName}
                  onChange={(e) => handleQuickFieldChange('guardianName', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Guardian Phone
                </label>
                <input
                  type="text"
                  placeholder="+263 77..."
                  value={quickForm.guardianPhone}
                  onChange={(e) => handleQuickFieldChange('guardianPhone', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-[11px] text-slate-500">
                Leave Portal Password blank or keep the suggested format (e.g.{' '}
                <span className="font-mono font-semibold text-slate-700">
                  {quickForm.name
                    ? dataService.generateStudentPassword(quickForm.name, quickForm.id)
                    : 'firstname@118'}
                </span>
                ). Works both online and offline.
              </p>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer active:scale-[0.99] shrink-0"
              >
                <UserPlus className="w-4 h-4" />
                <span>Add Student</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search by name, surname, or ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
          />
        </div>

        <div>
          <select
            value={selectedClassFilter}
            onChange={(e) => setSelectedClassFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-white font-medium focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
          >
            <option value="all">All Classes</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name} ({cls.formLevel})
              </option>
            ))}
          </select>
        </div>

        <div>
          <select
            value={selectedStatusFilter}
            onChange={(e) => setSelectedStatusFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-white font-medium focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Transferred">Transferred</option>
          </select>
        </div>
      </div>

      {/* Students Data Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[#082B63] font-bold">
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Student ID</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Assigned Stream</th>
                <th className="py-3 px-4">Portal Password</th>
                <th className="py-3 px-4">Gender</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {students.length > 0 ? (
                students.map((st, idx) => (
                  <tr key={st.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-2.5 px-4 text-center text-slate-400 tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-bold text-[#082B63]">{st.id}</td>
                    <td className="py-2.5 px-4 font-sans font-semibold text-slate-900">
                      {st.name} {st.surname}
                    </td>
                    <td className="py-2.5 px-4 font-sans text-slate-700">{st.className}</td>
                    <td className="py-2.5 px-4 font-sans">
                      {st.password ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="font-mono tracking-widest">••••••</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                          Not set
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-sans text-slate-600">{st.gender || '—'}</td>
                    <td className="py-2.5 px-4 text-center">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          st.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            st.status === 'Active' ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        />
                        {st.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      <div className="flex items-center justify-center gap-2 font-mono">
                        <button
                          type="button"
                          onClick={() => onOpenReportCard(st.id)}
                          className="text-xs font-semibold text-[#1557B0] hover:text-[#082B63] hover:underline cursor-pointer"
                          title="Generate Report Card"
                        >
                          Report
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(st)}
                          className="text-xs text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                          title="Edit Student"
                        >
                          Edit
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          onClick={() => setDeletingStudent(st)}
                          className="text-xs text-rose-600 hover:text-rose-800 hover:underline cursor-pointer"
                          title="Deactivate / Delete Student"
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 font-sans italic">
                    No student records found matching the search criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="p-3 bg-slate-50/80 border-t border-slate-200 text-xs font-mono text-slate-500 flex justify-between items-center">
          <span>Total Records: {students.length} candidates</span>
          <a
            href="/assets/aistudio/Lower6_Student_Register_Updated_029dc6d0.pdf"
            download="Lower6_Student_Register_Updated.pdf"
            className="flex items-center gap-1.5 text-[#1557B0] hover:text-[#082B63] font-semibold hover:underline"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Export Official Register (PDF)</span>
          </a>
        </div>
      </div>

      {/* Add / Edit Student Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 border border-slate-200">
            <div className="bg-gradient-to-r from-[#082B63] to-[#1557B0] text-white p-4 flex items-center justify-between">
              <h3 className="font-bold text-base">
                {editingStudent ? `Edit Student: ${editingStudent.name}` : 'Enroll New Student'}
              </h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-blue-200 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="p-6 space-y-4 text-xs sm:text-sm">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">First Name</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Surname</label>
                  <input
                    type="text"
                    required
                    value={formData.surname}
                    onChange={(e) => setFormData({ ...formData, surname: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Student ID</label>
                  <input
                    type="text"
                    required
                    value={formData.id}
                    onChange={(e) => setFormData({ ...formData, id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-semibold uppercase focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class</label>
                  <select
                    value={formData.classId}
                    onChange={(e) => setFormData({ ...formData, classId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Portal Password
                  </label>
                  <div className="relative">
                    <input
                      type={showModalPassword ? 'text' : 'password'}
                      required={!editingStudent}
                      placeholder={editingStudent ? 'Leave unchanged or enter new' : 'Set student password'}
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={() => setShowModalPassword(!showModalPassword)}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showModalPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                  <select
                    value={formData.gender}
                    onChange={(e) => setFormData({ ...formData, gender: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Guardian Name</label>
                  <input
                    type="text"
                    placeholder="Guardian full name"
                    value={formData.guardianName}
                    onChange={(e) => setFormData({ ...formData, guardianName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Guardian Phone</label>
                  <input
                    type="text"
                    placeholder="+263 77..."
                    value={formData.guardianPhone}
                    onChange={(e) => setFormData({ ...formData, guardianPhone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Account Status</label>
                <select
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Transferred">Transferred</option>
                </select>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl font-bold shadow-md cursor-pointer transition-all active:scale-[0.99]"
                >
                  {editingStudent ? 'Save Changes' : 'Enroll Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      {deletingStudent && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 border border-slate-200">
            <div className="flex items-center gap-3 text-amber-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="font-bold text-lg text-slate-900">Manage Student Record</h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600">
              Are you sure you want to modify{' '}
              <span className="font-bold text-slate-900">
                {deletingStudent.name} {deletingStudent.surname} ({deletingStudent.id})
              </span>
              ? As per school policy, soft deactivation is recommended to preserve past marks and term report cards.
            </p>

            <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingStudent(null)}
                className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleConfirmDelete(true)}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
              >
                Deactivate (Recommended)
              </button>
              <button
                type="button"
                onClick={() => handleConfirmDelete(false)}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
              >
                Permanently Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All Learners Confirmation Modal */}
      {isClearAllModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-[#082B63]">Remove All Learners?</h3>
                <p className="text-xs text-slate-500">This clears the student roster across all classes.</p>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              This will permanently remove all <span className="font-bold text-slate-900">{dataService.getStudents().length}</span> learner record(s) from both local storage and Cloud Firestore. All entered marks remain safely preserved in the database.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Type <span className="font-mono font-bold text-rose-700">CLEAR</span> to confirm
              </label>
              <input
                type="text"
                value={clearConfirmText}
                onChange={(e) => setClearConfirmText(e.target.value)}
                placeholder="CLEAR"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs uppercase focus:ring-2 focus:ring-rose-500 focus:outline-hidden"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isClearingAll}
                onClick={() => {
                  setClearConfirmText('');
                  setIsClearAllModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearingAll || clearConfirmText.trim().toUpperCase() !== 'CLEAR'}
                onClick={() => {
                  setClearConfirmText('');
                  handleClearAllLearners();
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl cursor-pointer"
              >
                {isClearingAll ? 'Removing...' : 'Yes, Remove All Learners'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminStudentsView;
