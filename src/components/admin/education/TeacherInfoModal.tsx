'use client';

import React, { useState, useMemo } from 'react';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription, 
  DialogFooter 
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { 
  Users, 
  Search, 
  GraduationCap, 
  Key, 
  Phone, 
  FileSpreadsheet, 
  UserCheck, 
  Info,
  CheckCircle2,
  Sparkles,
  Edit
} from 'lucide-react';
import { getAdminCustomTeacherCodes, normalizeImagePath } from '@/lib/professors-registry';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

interface TeacherInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  teacher: any | null;
  allStudents: any[];
  onExtendLimit?: (teacher: any) => void;
  onEditLink?: (teacher: any) => void;
}

export function TeacherInfoModal({ isOpen, onClose, teacher, allStudents, onExtendLimit, onEditLink }: TeacherInfoModalProps) {
  const [searchQuery, setSearchQuery] = useState('');

  // Determine the primary code of this teacher
  const teacherCode = useMemo(() => {
    if (!teacher) return '';
    const customCodes = getAdminCustomTeacherCodes();
    const customMatch = Object.values(customCodes).find(c => 
      c.id === teacher.id || 
      c.name === teacher.name || 
      (teacher.code && c.code === teacher.code)
    );
    const code = customMatch?.code || teacher.code || teacher.teacherCode || teacher.assistantCode || '';
    return (code || '').trim().toUpperCase();
  }, [teacher]);

  // Filter students who entered/used this doctor's code
  const connectedStudents = useMemo(() => {
    if (!teacher || !allStudents) return [];
    
    const candidateCodes = new Set<string>();
    if (teacherCode) candidateCodes.add(teacherCode.trim().toUpperCase());
    if (teacher.code) candidateCodes.add(String(teacher.code).trim().toUpperCase());
    if (teacher.teacherCode) candidateCodes.add(String(teacher.teacherCode).trim().toUpperCase());
    if (teacher.assistantCode) candidateCodes.add(String(teacher.assistantCode).trim().toUpperCase());
    if (teacher.id) candidateCodes.add(String(teacher.id).trim().toUpperCase());

    return allStudents.filter(student => {
      if (!student) return false;
      const pCode = ((student as any).professorCode || (student as any).teacherCode || (student as any).activeProfessorCode || '').trim().toUpperCase();
      const cArray = Array.isArray((student as any).connectedProfessors) 
        ? (student as any).connectedProfessors.map((c: any) => (c || '').trim().toUpperCase()) 
        : [];
      const tId = (student as any).teacherId;
      const tEmail = (student as any).teacherEmail;

      const hasMatchingCode = Array.from(candidateCodes).some(code => 
        (pCode && pCode === code) ||
        cArray.includes(code)
      );

      return (
        hasMatchingCode ||
        (teacher.id && tId === teacher.id) ||
        (teacher.email && tEmail === teacher.email)
      );
    });
  }, [allStudents, teacher, teacherCode]);

  // Filtered by student search query
  const filteredStudents = useMemo(() => {
    if (!searchQuery.trim()) return connectedStudents;
    const q = searchQuery.toLowerCase().trim();
    return connectedStudents.filter(s => 
      (s.name || '').toLowerCase().includes(q) ||
      (s.barcodeId || s.code || '').toLowerCase().includes(q) ||
      (s.phoneNumber || s.phone || '').includes(q) ||
      (s.academicYear || s.grade || '').toLowerCase().includes(q)
    );
  }, [connectedStudents, searchQuery]);

  const handleExportExcel = () => {
    if (!connectedStudents.length) return;
    const exportData = connectedStudents.map((s, idx) => ({
      '#': idx + 1,
      'اسم الطالب': s.name || 'طالب',
      'كود الطالب': s.barcodeId || s.code || '---',
      'رقم الهاتف': s.phoneNumber || s.phone || '---',
      'الفرقة / السنة الدراسية': s.academicYear || s.grade || '---',
      'تاريخ الانضمام': s.createdAt || s.registeredAt ? new Date(s.createdAt || s.registeredAt).toLocaleDateString('ar-EG') : '---'
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'الطلاب المربوطون');
    const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const data = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
    saveAs(data, `طلاب_الدكتور_${teacher?.name || 'teacher'}_${teacherCode}.xlsx`);
  };

  if (!teacher) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl bg-[#090D16] border border-[#1E293B] text-slate-100 rounded-3xl p-6 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col" dir="rtl">
        <DialogHeader className="space-y-3 pb-4 border-b border-[#1E293B] text-right">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Avatar className="h-14 w-14 rounded-2xl border-2 border-[#3B82F6]/30 shadow-md">
                <AvatarImage src={normalizeImagePath(teacher.profilePictureUrl || teacher.pfp || teacher.avatarUrl)} />
                <AvatarFallback className="bg-[#131C2E] text-[#3B82F6] font-bold text-lg">
                  {teacher.name?.slice(0, 2) || 'DR'}
                </AvatarFallback>
              </Avatar>
              <div className="text-right">
                <DialogTitle className="text-xl font-black text-white flex items-center gap-2">
                  <span>{teacher.name}</span>
                  {teacherCode && (
                    <Badge className="bg-[#2563EB] text-white font-mono font-black text-xs px-2.5 py-0.5 rounded-lg">
                      [{teacherCode}]
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-400 mt-1">
                  {teacher.subjects?.join(', ') || teacher.subject || 'عضو هيئة التدريس'} • {teacher.email}
                </DialogDescription>
              </div>
            </div>

            <Badge variant="outline" className="border-[#3B82F6]/40 bg-[#131C2E] text-[#3B82F6] text-xs px-3 py-1 font-bold flex items-center gap-1.5 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>حساب نشط ومعتمد</span>
            </Badge>
          </div>
        </DialogHeader>

        {/* Stats Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-4">
          <div className="p-4 rounded-2xl bg-[#0F172A] border border-[#3B82F6]/30 space-y-1">
            <span className="text-xs font-semibold text-slate-400 block flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>عدد الطلاب الذين أدخلوا الكود</span>
            </span>
            <div className="text-3xl font-black text-[#3B82F6] flex items-baseline gap-1 tabular-nums">
              <span>{connectedStudents.length}</span>
              <span className="text-xs font-normal text-slate-400">طالب</span>
            </div>
            <p className="text-[10px] text-slate-400">
              إجمالي الطلاب المربوطين بكود الدكتور
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#0F172A] border border-[#1E293B] space-y-1">
            <span className="text-xs font-semibold text-slate-400 block flex items-center gap-1">
              <Key className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>كود الدكتور المخصص</span>
            </span>
            <div className="text-2xl font-mono font-black text-[#F59E0B]">
              {teacherCode || 'غير مربوط'}
            </div>
            <p className="text-[10px] text-slate-400">
              الكود المستخدم لدخول منصة المحاضرات
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#0F172A] border border-[#1E293B] space-y-1">
            <span className="text-xs font-semibold text-slate-400 block flex items-center gap-1">
              <GraduationCap className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>كود المساعد (Assistant)</span>
            </span>
            <div className="text-xl font-mono font-bold text-[#3B82F6] truncate tabular-nums">
              {teacher.assistantCode || '---'}
            </div>
            <p className="text-[10px] text-slate-400">
              كود الدخول المخصص لمساعد الدكتور
            </p>
          </div>
        </div>

        {/* Students List Section */}
        <div className="flex-1 flex flex-col min-h-0 space-y-3 pt-2">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2 tabular-nums">
              <UserCheck className="w-4 h-4 text-[#3B82F6]" />
              <span>قائمة الطلاب الذين أدخلوا كود الدكتور ({connectedStudents.length})</span>
            </h3>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث باسم الطالب أو الكود..."
                  className="pr-8 h-8 text-xs bg-[#0F172A] border-[#1E293B] text-slate-200 placeholder:text-slate-500 focus-visible:ring-[#3B82F6]"
                />
              </div>

              {connectedStudents.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleExportExcel}
                  className="h-8 px-2.5 text-xs border-[#3B82F6]/40 text-[#3B82F6] hover:bg-[#131C2E] font-bold gap-1 shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>تصدير Excel</span>
                </Button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto border border-[#1E293B] rounded-2xl bg-[#0F172A] divide-y divide-[#1E293B] p-1 min-h-[160px]">
            {filteredStudents.length > 0 ? (
              filteredStudents.map((student, idx) => (
                <div key={student.id || idx} className="p-3 flex items-center justify-between gap-3 hover:bg-[#131C2E] transition-colors rounded-xl">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#131C2E] border border-[#1E293B] text-[#3B82F6] flex items-center justify-center font-bold text-xs tabular-nums shrink-0">
                      {idx + 1}
                    </div>
                    <div className="text-right">
                      <span className="font-bold text-xs text-slate-100 block">
                        {student.name || 'طالب غير مسمى'}
                      </span>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                        <span className="font-mono text-[#3B82F6] tabular-nums">كود الطالب: {student.barcodeId || student.code || '---'}</span>
                        {student.phoneNumber && (
                          <span className="flex items-center gap-1 text-slate-400 font-mono tabular-nums" dir="ltr">
                            <Phone className="w-3 h-3 text-slate-500" />
                            {student.phoneNumber}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-left shrink-0">
                    <Badge variant="outline" className="border-[#1E293B] bg-[#131C2E] text-slate-300 text-[10px] font-medium">
                      {student.academicYear || student.grade || 'جامعي'}
                    </Badge>
                  </div>
                </div>
              ))
            ) : (
              <div className="text-center py-10 space-y-2">
                <Info className="w-8 h-8 mx-auto text-slate-500" />
                <p className="text-xs text-slate-400 font-medium">
                  {searchQuery ? 'لا يوجد طلاب يطابقون كلمة البحث.' : 'لم يقم أي طالب بإدخال كود هذا الدكتور حتى الآن.'}
                </p>
                <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
                  عندما يربط الطلاب حساباتهم بكود هذا الدكتور [{teacherCode || '---'}], سيظهرون تلقائياً في هذه القائمة.
                </p>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="pt-3 border-t border-[#1E293B] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onExtendLimit && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onClose();
                  onExtendLimit(teacher);
                }}
                className="bg-[#131C2E] hover:bg-[#1E293B] text-[#F59E0B] border-[#F59E0B]/40 text-xs font-bold gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Extend Code Limit (توسيع حد الأكواد)</span>
              </Button>
            )}
            {onEditLink && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onClose();
                  onEditLink(teacher);
                }}
                className="bg-[#131C2E] hover:bg-[#1E293B] text-[#3B82F6] border-[#3B82F6]/40 text-xs font-bold gap-1.5 cursor-pointer"
              >
                <Edit className="w-3.5 h-3.5" />
                <span>Edit Code & Portal</span>
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="w-full sm:w-auto bg-[#131C2E] hover:bg-[#1E293B] text-slate-300 border-[#1E293B] text-xs font-bold cursor-pointer"
          >
            إغلاق
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
