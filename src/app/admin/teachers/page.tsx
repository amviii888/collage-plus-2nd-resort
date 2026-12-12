'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, Controller, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { 
  UploadCloud, 
  CheckCircle, 
  Sparkles, 
  GraduationCap, 
  Smartphone, 
  Link2, 
  Plus, 
  Trash2, 
  Edit, 
  Copy, 
  Check, 
  Search, 
  FolderGit2, 
  Layers, 
  ShieldCheck, 
  Image as ImageIcon,
  MoreVertical,
  Info
} from 'lucide-react';
import { useAuth, useFirestore, useUser, useCollection, useMemoFirebase } from '@/firebase';
import { useTranslation } from 'react-i18next';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { useToast } from '@/hooks/use-toast';
import { doc, setDoc, collection, getDocs } from 'firebase/firestore';
import { subjects } from '@/lib/subjects';
import { grades } from '@/lib/data';
import { teacherPlans } from '@/lib/teacher-plans';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { TeacherInfoModal } from '@/components/admin/education/TeacherInfoModal';
import { CldUploadButton } from 'next-cloudinary';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { PlaceHolderImages } from '@/lib/placeholder-images';
import { 
  ProfessorItem, 
  BUILTIN_APP_ICONS, 
  REGISTERED_PROFESSORS, 
  getActiveRegisteredProfessors,
  getAdminCustomTeacherCodes, 
  getDeletedBuiltinProfessors,
  saveAdminTeacherCodeMapping, 
  saveTeacherCodeMappingToCloudAndLocal,
  deleteAdminTeacherCodeMapping,
  deleteProfessorCompletely,
  normalizeImagePath,
  DEFAULT_CUSTOM_PROFESSOR_IMAGE,
  getTeacherCustomAvatar
} from '@/lib/professors-registry';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Teacher } from '@/lib/types';

const UNIVERSITY_GRADES = [
  'الفرقة الأولى (Year 1)',
  'الفرقة الثانية (Year 2)',
  'الفرقة الثالثة (Year 3)',
  'الفرقة الرابعة (Year 4)',
  'الفرقة الخامسة (Year 5)',
  'الدراسات العليا / الماجستير (Postgraduate)',
  'دكتوراة / أطباء الامتياز (PhD / Internship)'
];

const profileFormSchema = z.object({
  name: z.string().min(2, { message: 'Name must be at least 2 characters.' }),
  email: z.string().email({ message: 'Please enter a valid email.' }),
  password: z.string().min(6, { message: 'Password must be at least 6 characters.' }),
  initialCode: z.string().max(4, { message: 'Code must be 2 to 4 letters/numbers.' }).optional().or(z.literal('')),
  bio: z.string().max(300, { message: 'Bio cannot be longer than 300 characters.' }).optional(),
  profilePictureUrl: z.string().optional().or(z.literal('')),
  heroImageUrl: z.string().optional().or(z.literal('')),
  subjects: z.array(z.string()).optional(),
  gradesTaught: z.array(z.string()).optional(),
});

type ProfileFormValues = z.infer<typeof profileFormSchema>;

export default function AdminTeacherManagementPage() {
    const { t, i18n } = useTranslation();
    const auth = useAuth();
    const firestore = useFirestore();
    const { toast } = useToast();
    const router = useRouter();
    const { user, isUserLoading } = useUser();
    const [activeTab, setActiveTab] = useState<'codes' | 'create'>('codes');
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Code mappings state
    const [customCodes, setCustomCodes] = useState<Record<string, ProfessorItem>>({});
    const [refreshKey, setRefreshKey] = useState(0);
    const [selectedTeacherForMapping, setSelectedTeacherForMapping] = useState<any | null>(null);
    const [isMappingModalOpen, setIsMappingModalOpen] = useState(false);
    const [mappingCode, setMappingCode] = useState('');
    const [mappingAppNameAr, setMappingAppNameAr] = useState('');
    const [mappingAppNameEn, setMappingAppNameEn] = useState('');
    const [mappingSelectedIconPath, setMappingSelectedIconPath] = useState('/professors-custom/dr-farouk.svg');
    const [mappingCustomIconInput, setMappingCustomIconInput] = useState('');
    const [mappingHeroUrl, setMappingHeroUrl] = useState('');
    const [mappingError, setMappingError] = useState('');
    const [copiedCode, setCopiedCode] = useState<string | null>(null);
    const [searchFilter, setSearchFilter] = useState('');

    const [isExtendModalOpen, setIsExtendModalOpen] = useState(false);
    const [selectedTeacherForExtend, setSelectedTeacherForExtend] = useState<any | null>(null);
    const [extendAmount, setExtendAmount] = useState<number>(100);
    const [extendNotes, setExtendNotes] = useState<string>('');
    const [isExtending, setIsExtending] = useState(false);

    // Confirmation modals for Teacher Creation & Full Cascade Deletion
    const [createdTeacherConfirm, setCreatedTeacherConfirm] = useState<{
        id: string;
        name: string;
        email: string;
        code?: string;
        hasPicture: boolean;
    } | null>(null);
    const [pendingDeleteTeacher, setPendingDeleteTeacher] = useState<{
        code: string;
        teacherId?: string;
        teacherName?: string;
        teacherEmail?: string;
    } | null>(null);
    const [isDeletingTeacher, setIsDeletingTeacher] = useState(false);

    const handleOpenExtendModal = (teacher: any) => {
        setSelectedTeacherForExtend(teacher);
        setExtendAmount(100);
        setExtendNotes('');
        setIsExtendModalOpen(true);
    };

    const handleSaveCodeExtension = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedTeacherForExtend || !firestore) return;
        setIsExtending(true);

        try {
            const tRef = doc(firestore, 'teachers', selectedTeacherForExtend.id);
            const currentUsage = selectedTeacherForExtend.codeUsage || { date: new Date().toISOString().split('T')[0], count: 0, limit: 300, extraRemaining: 0 };
            const currentExtra = currentUsage.extraRemaining || 0;
            const newExtraTotal = currentExtra + Number(extendAmount);
            const newLimit = 300 + newExtraTotal;

            const newExtensionRecord = {
                id: 'ext_' + Date.now(),
                amount: Number(extendAmount),
                grantedAt: new Date().toISOString(),
                adminEmail: user?.email || 'admin@mol5saty.com',
                notes: extendNotes.trim() || 'مدد من لوحة تحكم الأدمن'
            };

            const existingHistory = selectedTeacherForExtend.extensionHistory || [];

            await setDoc(tRef, {
                codeUsage: {
                    ...currentUsage,
                    limit: newLimit,
                    extraRemaining: newExtraTotal,
                    extraRequested: false
                },
                extensionHistory: [newExtensionRecord, ...existingHistory]
            }, { merge: true });

            toast({
                title: '🎉 تم إضافة الأكواد وتوسيع الحد بنجاح!',
                description: `تم منح الأستاذ ${selectedTeacherForExtend.name} +${extendAmount} كود إضافي. الحد الإجمالي الحالي: ${newLimit}.`
            });

            setIsExtendModalOpen(false);
        } catch (err: any) {
            toast({
                title: 'خطأ أثناء توسيع الحد',
                description: err.message || 'فشل تحديث حدود الأكواد.',
                variant: 'destructive'
            });
        } finally {
            setIsExtending(false);
        }
    };

    const [libraryThemes, setLibraryThemes] = useState<any[]>([]);
    const [mappingAssignedThemeId, setMappingAssignedThemeId] = useState('default');

    // Fetch published themes from library_themes collection
    useEffect(() => {
        if (!firestore) return;
        const fetchThemes = async () => {
            try {
                const themesSnap = await getDocs(collection(firestore, 'library_themes'));
                const loaded: any[] = [];
                themesSnap.forEach((docSnap) => {
                    loaded.push({ id: docSnap.id, ...docSnap.data() });
                });
                setLibraryThemes(loaded);
            } catch (err) {
                console.error("Failed to fetch library themes for doctor management:", err);
            }
        };
        fetchThemes();
    }, [firestore, isMappingModalOpen]);

    // Fetch teachers from Firestore
    const teachersColRef = useMemoFirebase(() => {
        if (!firestore) return null;
        return collection(firestore, 'teachers');
    }, [firestore]);
    const { data: rawCloudTeachers } = useCollection<Teacher>(teachersColRef);
    const [hiddenStaff, setHiddenStaff] = useState<{ emails: string[]; uids: string[] }>({ emails: [], uids: [] });

    const cloudTeachers = useMemo(() => {
        if (!rawCloudTeachers) return [];
        const hiddenEmails = new Set(hiddenStaff.emails.map((e) => e.toLowerCase()));
        const hiddenUids = new Set(hiddenStaff.uids);
        return rawCloudTeachers.filter((t: any) => {
            const email = typeof t?.email === 'string' ? t.email.trim().toLowerCase() : '';
            const role = typeof t?.role === 'string' ? t.role.trim().toLowerCase() : '';
            if (hiddenUids.has(t?.id)) return false;
            if (email && hiddenEmails.has(email)) return false;
            if (role === 'admin' || role === 's admin' || role === 'super admin' || role === 'librarian') return false;
            return true;
        });
    }, [rawCloudTeachers, hiddenStaff]);

    // Fetch students from Firestore for student code tracking
    const studentsColRef = useMemoFirebase(() => {
        if (!firestore) return null;
        return collection(firestore, 'students');
    }, [firestore]);
    const { data: cloudStudents } = useCollection<any>(studentsColRef);

    const [infoTeacher, setInfoTeacher] = useState<any | null>(null);
    const [isInfoModalOpen, setIsInfoModalOpen] = useState(false);

    // Server-verified admins only guard (also enforced by admin/layout.tsx)
    useEffect(() => {
        if (!isUserLoading) {
            import('@/lib/admin-client').then(({ verifyAdminSessionClient }) =>
                verifyAdminSessionClient().then((session) => {
                    if (!session) {
                        router.replace('/profile');
                    } else if (session.hiddenStaff) {
                        setHiddenStaff(session.hiddenStaff);
                    }
                })
            );
        }
    }, [isUserLoading, router]);

    // Load admin custom codes on mount & sync from Firestore teacher_codes collection
    useEffect(() => {
        const loadCodes = () => {
            setCustomCodes(getAdminCustomTeacherCodes());
            setRefreshKey(prev => prev + 1);
        };
        loadCodes();

        if (firestore) {
            getDocs(collection(firestore, 'teacher_codes'))
                .then((snap) => {
                    snap.forEach((docSnap) => {
                        const dt = docSnap.data() as any;
                        const code = String(dt?.code || docSnap.id || '').trim().toUpperCase();
                        if (!code || !/^[A-Z0-9]{2,4}$/.test(code)) return;
                        const resolvedId = dt.id || docSnap.id;
                        saveAdminTeacherCodeMapping({
                            id: resolvedId,
                            code,
                            name: dt.name || 'أستاذ المادة',
                            titleAr: dt.titleAr || '',
                            titleEn: dt.titleEn || '',
                            subjectAr: dt.subjectAr || 'المادة',
                            subjectEn: dt.subjectEn || 'Subject',
                            facultyAr: dt.facultyAr || '',
                            facultyEn: dt.facultyEn || '',
                            avatarUrl: dt.avatarUrl || dt.profilePictureUrl || '',
                            heroImageUrl: dt.heroImageUrl || '',
                            appIconPath: dt.appIconPath || dt.avatarUrl || '',
                            appIconEmoji: dt.appIconEmoji || '',
                            appNameAr: dt.appNameAr || '',
                            appNameEn: dt.appNameEn || '',
                            themeColor: dt.themeColor || '#2563eb',
                            coursesCount: dt.coursesCount || 0,
                            studentsCount: dt.studentsCount || 0,
                            descriptionAr: dt.descriptionAr || '',
                            descriptionEn: dt.descriptionEn || '',
                            assignedThemeId: dt.assignedThemeId || 'default',
                        });
                        // Ensure zero-PII public_teachers entry exists for signup lookup
                        setDoc(doc(firestore, 'public_teachers', resolvedId), {
                            id: resolvedId,
                            code,
                            teacherCode: code,
                            name: dt.name || 'أستاذ المادة',
                            titleAr: dt.titleAr || '',
                            titleEn: dt.titleEn || '',
                            subject: dt.subjectAr || dt.subjectEn || '',
                            subjectAr: dt.subjectAr || '',
                            subjectEn: dt.subjectEn || '',
                            facultyAr: dt.facultyAr || '',
                            facultyEn: dt.facultyEn || '',
                            avatarUrl: normalizeImagePath(dt.avatarUrl || dt.profilePictureUrl || ''),
                            heroImageUrl: normalizeImagePath(dt.heroImageUrl || ''),
                            appIconPath: normalizeImagePath(dt.appIconPath || dt.avatarUrl || ''),
                            appIconEmoji: dt.appIconEmoji || '',
                            appNameAr: dt.appNameAr || '',
                            appNameEn: dt.appNameEn || '',
                            themeColor: dt.themeColor || '#2563eb',
                            assignedThemeId: dt.assignedThemeId || 'default',
                            coursesCount: dt.coursesCount || 0,
                            studentsCount: dt.studentsCount || 0,
                        }, { merge: true }).catch(() => {});
                    });
                })
                .catch(() => {});
        }

        window.addEventListener('admin_teacher_codes_updated', loadCodes);
        return () => window.removeEventListener('admin_teacher_codes_updated', loadCodes);
    }, [firestore]);

    // Ensure any already-linked teacher in teachers collection is synced to teacher_codes + public_teachers
    useEffect(() => {
        if (!firestore || !cloudTeachers || cloudTeachers.length === 0) return;
        cloudTeachers.forEach((t: any) => {
            const rawCode = String(t?.code || t?.teacherCode || '').trim().toUpperCase();
            if (!/^[A-Z0-9]{2,4}$/.test(rawCode)) return;
            const avatar = normalizeImagePath(t.profilePictureUrl || t.avatarUrl || t.appIconPath || '');
            const hero = normalizeImagePath(t.heroImageUrl || '');
            const subj = Array.isArray(t.subjects) && t.subjects[0] ? String(t.subjects[0]) : (t.subject || 'الجامعة');
            setDoc(doc(firestore, 'teacher_codes', rawCode), {
                id: t.id,
                code: rawCode,
                name: t.name || 'أستاذ المادة',
                subjectAr: subj,
                subjectEn: subj,
                avatarUrl: avatar,
                profilePictureUrl: avatar,
                heroImageUrl: hero,
                appIconPath: normalizeImagePath(t.appIconPath || avatar),
                appIconEmoji: t.appIconEmoji || '',
                appNameAr: t.appNameAr || `منصة ${t.name} [${rawCode}]`,
                appNameEn: t.appNameEn || `${t.name} Portal [${rawCode}]`,
                themeColor: t.themeColor || '#2563eb',
                assignedThemeId: t.assignedThemeId || t.customTheme?.themeClass || 'default',
            }, { merge: true }).catch(() => {});
            setDoc(doc(firestore, 'public_teachers', t.id), {
                id: t.id,
                code: rawCode,
                teacherCode: rawCode,
                name: t.name || 'أستاذ المادة',
                subject: subj,
                subjectAr: subj,
                subjectEn: subj,
                avatarUrl: avatar,
                heroImageUrl: hero,
                appIconPath: normalizeImagePath(t.appIconPath || avatar),
                appIconEmoji: t.appIconEmoji || '',
                appNameAr: t.appNameAr || `منصة ${t.name} [${rawCode}]`,
                appNameEn: t.appNameEn || `${t.name} Portal [${rawCode}]`,
                themeColor: t.themeColor || '#2563eb',
                assignedThemeId: t.assignedThemeId || t.customTheme?.themeClass || 'default',
            }, { merge: true }).catch(() => {});
        });
    }, [firestore, cloudTeachers]);

    // Combine cloud teachers + preset professors for comprehensive management
    const allManageableTeachers = useMemo(() => {
        const list: Array<{ id: string; name: string; email?: string; pfp?: string; hero?: string; subject?: string }> = [];
        const deletedRaw = getDeletedBuiltinProfessors();
        const deletedUpper = deletedRaw.map(d => (d || '').toUpperCase());

        const isDeleted = (id?: string, name?: string, code?: string) => {
            if (id && (deletedRaw.includes(id) || deletedUpper.includes(id.toUpperCase()))) return true;
            if (name && (deletedRaw.includes(name) || deletedUpper.includes(name.toUpperCase()))) return true;
            if (code && (deletedRaw.includes(code) || deletedUpper.includes(code.toUpperCase()))) return true;
            return false;
        };

        // Add cloud registered teachers
        if (cloudTeachers) {
            cloudTeachers.forEach(t => {
                const cloudCode = ((t as any).code || (t as any).teacherCode || '').trim().toUpperCase();
                if (isDeleted(t.id, t.name, cloudCode)) return;
                const custom = Object.values(customCodes).find(c => c.id === t.id || c.name === t.name || (cloudCode && c.code === cloudCode));
                const rawPfp = custom?.avatarUrl || custom?.appIconPath || t.profilePictureUrl || (t as any).avatarUrl || getTeacherCustomAvatar(t.id || t.name);
                list.push({
                    id: t.id,
                    name: t.name,
                    email: t.email,
                    code: custom?.code || cloudCode || undefined,
                    pfp: normalizeImagePath(rawPfp),
                    hero: normalizeImagePath(t.heroImageUrl),
                    subject: t.subjects?.join(', ') || 'General'
                } as any);
            });
        }

        // Add active built-in professors as manageable entries if not existing
        getActiveRegisteredProfessors().forEach(p => {
            if (!p) return;
            if (isDeleted(p.id, p.name, p.code)) return;
            if (!list.some(item => item.name === p.name || item.id === p.id || (p.code && item.id === p.code))) {
                const custom = Object.values(customCodes).find(c => c.id === p.id || c.name === p.name || c.code === p.code);
                const codeSlug = (p.code || 'prof').toLowerCase();
                const rawPfp = custom?.avatarUrl || custom?.appIconPath || p.avatarUrl || p.appIconPath || getTeacherCustomAvatar(p.id || p.name || p.code);
                list.push({
                    id: p.id || p.code || String(Math.random()),
                    name: p.name || 'أستاذ مادة',
                    email: `${codeSlug}@faculty.mol5saty.com`,
                    pfp: normalizeImagePath(rawPfp),
                    hero: normalizeImagePath(p.heroImageUrl),
                    subject: p.subjectAr || 'عام'
                });
            }
        });

        if (searchFilter) {
            const q = searchFilter.toLowerCase();
            return list.filter(item => 
                item.name.toLowerCase().includes(q) || 
                item.subject?.toLowerCase().includes(q) ||
                item.email?.toLowerCase().includes(q)
            );
        }

        return list;
    }, [cloudTeachers, customCodes, searchFilter, refreshKey]);

    // Open link modal for specific teacher
    const handleOpenMappingForTeacher = (teacher: any) => {
        setSelectedTeacherForMapping(teacher);
        
        // Check if already mapped
        const existingEntry = Object.values(customCodes).find(c => c.id === teacher.id || c.name === teacher.name || (teacher.code && c.code === teacher.code));
        if (existingEntry) {
            setMappingCode(existingEntry.code);
            setMappingAppNameAr(existingEntry.appNameAr);
            setMappingAppNameEn(existingEntry.appNameEn);
            setMappingSelectedIconPath(normalizeImagePath(existingEntry.appIconPath || existingEntry.avatarUrl));
            setMappingHeroUrl(normalizeImagePath(existingEntry.heroImageUrl || teacher.hero || ''));
            setMappingAssignedThemeId(existingEntry.assignedThemeId || 'default');
        } else {
            // Suggest 2-4 letter uppercase code from name or defaults
            const suggestedCode = teacher.name.includes('فاروق') ? 'VV' : 
                                  teacher.name.includes('خليل') ? 'VX' : 
                                  teacher.name.includes('أحمد') ? 'PHYS' : 
                                  'PROF';
            setMappingCode(suggestedCode);
            setMappingAppNameAr(`منصة ${teacher.name} [${suggestedCode}]`);
            setMappingAppNameEn(`${teacher.name} Portal [${suggestedCode}]`);
            setMappingSelectedIconPath(normalizeImagePath(teacher.pfp || getTeacherCustomAvatar(teacher.id || teacher.name) || DEFAULT_CUSTOM_PROFESSOR_IMAGE));
            setMappingHeroUrl(teacher.hero || PlaceHolderImages.find(p => p.id === 'teacher-hero')?.imageUrl || '');
            setMappingAssignedThemeId('default');
        }

        setMappingCustomIconInput('');
        setMappingError('');
        setIsMappingModalOpen(true);
    };

    // Save mapping logic
    const handleSaveMapping = async (e: React.FormEvent) => {
        e.preventDefault();
        setMappingError('');

        const cleanCode = (mappingCode || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{2,4}$/.test(cleanCode)) {
            setMappingError('الكود يجب أن يتكون من 2 إلى 4 أحرف إنجليزية أو أرقام فقط (مثل VV أو VX أو PHYS أو MATH).');
            return;
        }

        const effectiveIconPath = normalizeImagePath(mappingSelectedIconPath);
        const teacherSubject = selectedTeacherForMapping?.subject || 'التخصص الجامعي';
        const previousMappedCode = Object.values(customCodes).find(
            (c) => c.id === selectedTeacherForMapping?.id || c.name === selectedTeacherForMapping?.name
        )?.code || selectedTeacherForMapping?.code || null;

        const updatedItem: ProfessorItem = {
            id: selectedTeacherForMapping?.id || `teacher_${cleanCode.toLowerCase()}`,
            code: cleanCode,
            name: selectedTeacherForMapping?.name || 'أستاذ معتمد',
            titleAr: `أستاذ ${teacherSubject}`,
            titleEn: `Professor of ${teacherSubject}`,
            subjectAr: teacherSubject,
            subjectEn: teacherSubject,
            facultyAr: 'الكلية والجامعة',
            facultyEn: 'Faculty Department',
            avatarUrl: effectiveIconPath || normalizeImagePath(selectedTeacherForMapping?.pfp) || '',
            heroImageUrl: normalizeImagePath(mappingHeroUrl) || '',
            appIconPath: effectiveIconPath,
            appIconEmoji: '',
            appNameAr: mappingAppNameAr || `منصة ${selectedTeacherForMapping?.name} [${cleanCode}]`,
            appNameEn: mappingAppNameEn || `${selectedTeacherForMapping?.name} Portal [${cleanCode}]`,
            themeColor: '#2563eb',
            coursesCount: 0,
            studentsCount: 0,
            descriptionAr: `البوابة الأكاديمية الرسمية لمحاضرات وبنوك أسئلة ${selectedTeacherForMapping?.name}.`,
            descriptionEn: `Official academic portal for ${selectedTeacherForMapping?.name}.`,
            assignedThemeId: mappingAssignedThemeId
        };

        try {
            await saveTeacherCodeMappingToCloudAndLocal(updatedItem, firestore, { previousCode: previousMappedCode });
            const current = getAdminCustomTeacherCodes();
            setCustomCodes(current);
            setRefreshKey(prev => prev + 1);

            if (typeof window !== 'undefined') {
                window.dispatchEvent(new Event('app_branding_changed'));
                window.dispatchEvent(new Event('app_icon_changed'));
                window.dispatchEvent(new Event('connected_professors_updated'));
            }

            toast({
                title: 'تم ربط الكود بنجاح! 🎓',
                description: `تم ربط الدكتور ${updatedItem.name} بالكود [${cleanCode}] وحفظه في السحابة فوراً.`,
            });

            setIsMappingModalOpen(false);
        } catch (err: any) {
            setMappingError(err?.message || 'فشل حفظ الكود في قاعدة البيانات. تأكد من صلاحيات الأدمن ثم أعد المحاولة.');
            toast({
                variant: 'destructive',
                title: 'فشل حفظ كود الدكتور في السحابة',
                description: err?.message || 'لم يتم حفظ الربط في Firestore.',
            });
        }
    };

    const handleDeleteMapping = (code: string, teacherId?: string, teacherName?: string, teacherEmail?: string) => {
        setPendingDeleteTeacher({ code, teacherId, teacherName, teacherEmail });
    };

    const executeConfirmDeleteTeacher = async () => {
        if (!pendingDeleteTeacher) return;
        const { code, teacherId, teacherName, teacherEmail } = pendingDeleteTeacher;
        setIsDeletingTeacher(true);
        try {
            const headers: Record<string, string> = {
                'Content-Type': 'application/json',
                'X-Requested-With': 'Mol5satyClient',
            };
            try {
                const token = await auth?.currentUser?.getIdToken();
                if (token) headers.Authorization = `Bearer ${token}`;
            } catch {}

            const res = await fetch('/api/admin/delete-teacher', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    teacherId: teacherId || '',
                    teacherCode: code || '',
                    teacherEmail: teacherEmail || '',
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data?.error || 'Failed to cascade-delete teacher.');
            }

            await deleteProfessorCompletely(code, firestore);
            if (teacherId && teacherId !== code) {
                await deleteProfessorCompletely(teacherId, firestore);
            }
            if (teacherName) {
                await deleteProfessorCompletely(teacherName, firestore);
            }

            const current = getAdminCustomTeacherCodes();
            setCustomCodes({ ...current });
            setRefreshKey(prev => prev + 1);
            setPendingDeleteTeacher(null);

            toast({
                title: 'تم حذف حساب الأستاذ وكافة بياناته نهائياً 🗑️',
                description: `تم مسح حساب ${teacherName || code} مع جميع الكورسات والأكواد والملفات المرتبطة به بالكامل.`,
            });
        } catch (e: any) {
            toast({
                title: 'خطأ أثناء الحذف الكامل',
                description: e.message || 'فشل حذف الأستاذ وبياناته.',
                variant: 'destructive',
            });
        } finally {
            setIsDeletingTeacher(false);
        }
    };

    const handleCopy = (code: string) => {
        navigator.clipboard.writeText(code);
        setCopiedCode(code);
        toast({ title: 'تم النسخ!', description: `تم نسخ الكود [${code}].` });
        setTimeout(() => setCopiedCode(null), 2000);
    };

    // Account creation form
    const form = useForm<ProfileFormValues>({
        resolver: zodResolver(profileFormSchema),
        defaultValues: {
            name: '', email: '', password: '', initialCode: '', bio: '', profilePictureUrl: '', heroImageUrl: '', subjects: [], gradesTaught: [],
        },
    });

    const onSubmitNewTeacher = async (data: ProfileFormValues) => {
        if (!auth || !firestore) {
            toast({ variant: 'destructive', title: t('Error'), description: t('Firebase not available.') });
            return;
        }
        const cleanInitialCode = (data.initialCode || '').trim().toUpperCase();
        if (cleanInitialCode && !/^[A-Z0-9]{2,4}$/.test(cleanInitialCode)) {
            toast({
                variant: 'destructive',
                title: 'كود الانضمام غير صالح',
                description: 'يجب أن يكون الكود من 2 إلى 4 أحرف إنجليزية أو أرقام (أو اتركه فارغاً ليضبطه الأستاذ بنفسه).',
            });
            return;
        }

        setIsSubmitting(true);
        const basicPlan = teacherPlans.find(p => p.id === 'basic');

        try {
            const { initializeApp, deleteApp } = await import('firebase/app');
            const { getAuth, createUserWithEmailAndPassword, signOut } = await import('firebase/auth');
            const { firebaseConfig } = await import('@/firebase/config');

            let secondaryApp;
            let secondaryAuth;
            const appName = `temp-teacher-register-${Date.now()}`;
            
            try {
                secondaryApp = initializeApp(firebaseConfig, appName);
                secondaryAuth = getAuth(secondaryApp);
            } catch (initErr) {
                console.error("Secondary app init failed, falling back", initErr);
            }

            let teacherId;
            if (secondaryAuth) {
                const userCredential = await createUserWithEmailAndPassword(secondaryAuth, data.email, data.password);
                teacherId = userCredential.user.uid;
                await signOut(secondaryAuth);
                if (secondaryApp) await deleteApp(secondaryApp);
            } else {
                const userCredential = await createUserWithEmailAndPassword(auth, data.email, data.password);
                teacherId = userCredential.user.uid;
            }

            const assistantCode = 'ASST' + Math.random().toString(36).substring(2, 8).toUpperCase();
            // No default picture: stay blank unless explicitly uploaded so the teacher sets up their own profile
            const finalPfp = normalizeImagePath(data.profilePictureUrl || '');
            const finalHero = normalizeImagePath(data.heroImageUrl || '');
            const finalSubjects = (data.subjects || []).map(s => s.trim()).filter(Boolean);
            const finalGrades = (data.gradesTaught || []).filter(Boolean);

            const teacherRef = doc(firestore, 'teachers', teacherId);
            await setDoc(teacherRef, {
                id: teacherId, 
                name: data.name, 
                email: data.email, 
                bio: data.bio || '',
                profilePictureUrl: finalPfp,
                avatarUrl: finalPfp,
                heroImageUrl: finalHero,
                code: cleanInitialCode || '',
                teacherCode: cleanInitialCode || '',
                subjects: finalSubjects,
                gradesTaught: finalGrades,
                approved: true,
                assistantCode,
                planId: basicPlan?.id || 'basic', 
                planName: basicPlan?.title || 'Basic',
                createdAt: new Date().toISOString()
            });

            const userRef = doc(firestore, 'users', teacherId);
            await setDoc(userRef, {
                uid: teacherId,
                email: data.email,
                name: data.name,
                role: 'teacher',
                profilePictureUrl: finalPfp,
                createdAt: new Date().toISOString()
            });

            await setDoc(doc(firestore, 'public_teachers', teacherId), {
                id: teacherId,
                name: data.name,
                code: cleanInitialCode || '',
                teacherCode: cleanInitialCode || '',
                subject: finalSubjects[0] || '',
                subjectAr: finalSubjects[0] || '',
                avatarUrl: finalPfp,
                heroImageUrl: finalHero,
                gradesTaught: finalGrades,
                coursesCount: 0,
                studentsCount: 0,
                updatedAt: new Date().toISOString(),
            }, { merge: true }).catch(() => {});

            if (cleanInitialCode) {
                await saveTeacherCodeMappingToCloudAndLocal({
                    id: teacherId,
                    code: cleanInitialCode,
                    name: data.name,
                    titleAr: finalSubjects[0] ? `أستاذ ${finalSubjects[0]}` : 'أستاذ جامعي',
                    titleEn: finalSubjects[0] ? `Professor of ${finalSubjects[0]}` : 'Professor',
                    subjectAr: finalSubjects[0] || '',
                    subjectEn: finalSubjects[0] || '',
                    facultyAr: '',
                    facultyEn: '',
                    avatarUrl: finalPfp,
                    heroImageUrl: finalHero,
                    appIconPath: finalPfp,
                    appIconEmoji: '',
                    appNameAr: `منصة ${data.name} [${cleanInitialCode}]`,
                    appNameEn: `${data.name} Portal [${cleanInitialCode}]`,
                    themeColor: '#2563eb',
                    coursesCount: 0,
                    studentsCount: 0,
                    descriptionAr: data.bio || '',
                    descriptionEn: '',
                    assignedThemeId: 'default',
                }, firestore).catch(() => {});
            }

            setCreatedTeacherConfirm({
                id: teacherId,
                name: data.name,
                email: data.email,
                code: cleanInitialCode || undefined,
                hasPicture: Boolean(finalPfp),
            });

            toast({ title: 'تم إنشاء حساب الأستاذ بنجاح ✓', description: `${data.name} (${data.email})` });
            form.reset();
            setActiveTab('codes');
        } catch (error: any) {
            toast({ variant: 'destructive', title: t('Registration Failed'), description: error.message || t('An unknown error occurred.') });
        } finally {
            setIsSubmitting(false);
        }
    };

    const handlePfpUpload = (result: any) => form.setValue('profilePictureUrl', result.info.secure_url, { shouldValidate: true });
    const pfpUrl = form.watch('profilePictureUrl');

    return (
        <div className="p-4 sm:p-8 max-w-6xl mx-auto space-y-6" dir={i18n.language === 'ar' ? 'rtl' : 'ltr'}>
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white flex items-center gap-2.5">
                        <GraduationCap className="w-8 h-8 text-blue-600" />
                        <span>{t('Doctor Codes & App Branding Management')}</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                        {t('Link doctor accounts with 2-4 letter codes and codebase icons.')}
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <Button
                        variant={activeTab === 'codes' ? 'default' : 'outline'}
                        onClick={() => setActiveTab('codes')}
                        className={activeTab === 'codes' ? 'bg-blue-600 text-white font-bold' : ''}
                    >
                        <Link2 className="w-4 h-4 ml-1.5" />
                        <span>{t('Link Codes & Icons')}</span>
                    </Button>
                    <Button
                        variant={activeTab === 'create' ? 'default' : 'outline'}
                        onClick={() => setActiveTab('create')}
                        className={activeTab === 'create' ? 'bg-blue-600 text-white font-bold' : ''}
                    >
                        <Plus className="w-4 h-4 ml-1.5" />
                        <span>{t('Create New Account')}</span>
                    </Button>
                </div>
            </div>

            {/* TAB 1: Doctor Codes & App Branding Mapping */}
            {activeTab === 'codes' && (
                <div className="space-y-6">
                    {/* Information Banner on Custom Code Folder */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                        <div className="space-y-1">
                            <div className="flex items-center gap-2 text-blue-800 dark:text-blue-300 font-bold text-sm">
                                <FolderGit2 className="w-4 h-4" />
                                <span>{t('Custom Icon Codebase Folder:')}</span>
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed font-mono">
                                {t('Project folder path:')} <code className="bg-white dark:bg-slate-900 px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800 font-bold">/public/professors-custom/</code>
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                {t('Upload or place custom images inside /public/professors-custom/ to link with doctors immediately.')}
                            </p>
                        </div>

                        <Badge className="bg-[#2563EB] text-white font-mono text-xs px-3 py-1 tabular-nums">
                            {Object.keys(customCodes).length} {t('active code(s)')}
                        </Badge>
                    </div>

                    {/* Active Mapped Codes Grid */}
                    <div className="space-y-3">
                        <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Smartphone className="w-4 h-4 text-blue-600" />
                            <span>{t('Currently Mapped Doctor Codes:')}</span>
                        </h2>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {/* Dynamic active default + custom codes */}
                            {Object.entries({
                                ...getActiveRegisteredProfessors().reduce((acc, p) => ({ ...acc, [p.code]: p }), {} as Record<string, ProfessorItem>),
                                ...customCodes
                            })
                            .filter(([code, prof]) => {
                                if (!prof) return false;
                                const deletedRaw = getDeletedBuiltinProfessors();
                                const deletedUpper = deletedRaw.map(d => (d || '').toUpperCase());
                                return !deletedUpper.includes(code.toUpperCase()) && 
                                       !deletedUpper.includes((prof.id || '').toUpperCase()) &&
                                       !deletedRaw.includes(prof.name);
                            })
                            .map(([code, prof]) => {
                                if (!prof) return null;
                                return (
                                    <Card key={code} className="border border-slate-200 dark:border-[#1E293B] shadow-sm hover:shadow-md transition-all bg-white dark:bg-[#0F172A] overflow-hidden">
                                        <CardContent className="p-4 space-y-3">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 dark:border-[#1E293B] shrink-0 bg-slate-100 dark:bg-[#131C2E] flex items-center justify-center">
                                                        {prof.avatarUrl ? (
                                                            <img src={prof.avatarUrl} alt={prof.name} className="w-full h-full object-cover" />
                                                        ) : (
                                                            <span className="font-black text-sm text-blue-600 dark:text-blue-400">
                                                                {(prof.name || code || 'T').slice(0, 2)}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div>
                                                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{prof.name}</h3>
                                                        <p className="text-[11px] text-slate-500">{prof.subjectAr}</p>
                                                    </div>
                                                </div>

                                                <button
                                                    onClick={() => handleCopy(code)}
                                                    className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-[#131C2E] border border-blue-200 dark:border-[#1E293B] text-blue-700 dark:text-[#3B82F6] font-mono font-black text-xs flex items-center gap-1 hover:bg-blue-100 dark:hover:bg-[#1E293B] transition-colors tabular-nums"
                                                    title={t('Copy Doctor Code')}
                                                >
                                                    {copiedCode === code ? <Check className="w-3 h-3 text-[#3B82F6]" /> : <Copy className="w-3 h-3" />}
                                                    <span>{code}</span>
                                                </button>
                                            </div>

                                            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-200/80 dark:border-[#1E293B] text-[11px] space-y-1">
                                                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                                                    <span>{t('App Icon:')}</span>
                                                    <span className="font-mono text-slate-900 dark:text-white font-bold text-[10px] truncate max-w-[150px]">
                                                        {prof.appIconPath}
                                                    </span>
                                                </div>
                                                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                                                    <span>{t('App Name for Students:')}</span>
                                                    <span className="text-blue-600 dark:text-[#3B82F6] font-semibold truncate max-w-[150px]">
                                                        {prof.appNameAr}
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100 dark:border-[#1E293B]">
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            className="h-8 px-2.5 text-xs font-bold border-slate-300 dark:border-[#1E293B] dark:bg-[#131C2E] text-[#F59E0B] gap-1"
                                                            title={t('Info & Student Code Tracker')}
                                                        >
                                                            <MoreVertical className="w-3.5 h-3.5" />
                                                            <span>Info</span>
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent align="end" className="bg-[#0F172A] border-[#1E293B] text-slate-100 p-1 rounded-xl">
                                                        <DropdownMenuItem
                                                            onClick={() => {
                                                                setInfoTeacher({ ...prof, code });
                                                                setIsInfoModalOpen(true);
                                                            }}
                                                            className="gap-2 cursor-pointer text-xs font-bold text-[#3B82F6] focus:text-blue-300 focus:bg-[#131C2E] p-2 rounded-lg"
                                                        >
                                                            <Info className="w-4 h-4 text-[#3B82F6]" />
                                                            <span>Info (عدد وحسابات الطلاب المربوطة)</span>
                                                        </DropdownMenuItem>
                                                        <DropdownMenuItem
                                                            onClick={() => handleOpenExtendModal({ ...prof, code })}
                                                            className="gap-2 cursor-pointer text-xs font-bold text-[#F59E0B] focus:text-amber-300 focus:bg-[#131C2E] p-2 rounded-lg mt-1"
                                                        >
                                                            <Sparkles className="w-4 h-4 text-[#F59E0B]" />
                                                            <span>Extend Code Limit (توسيع حد الأكواد)</span>
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>

                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => handleOpenMappingForTeacher({ id: prof.id, name: prof.name, pfp: prof.avatarUrl, hero: prof.heroImageUrl, subject: prof.subjectAr })}
                                                    className="h-8 text-xs gap-1 border-slate-300 dark:border-slate-700"
                                                >
                                                    <Edit className="w-3 h-3" />
                                                    <span>{t('Edit Link')}</span>
                                                </Button>

                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => handleDeleteMapping(code, prof.id, prof.name)}
                                                    className="h-8 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                                                    title={t('Delete Doctor & Code')}
                                                    aria-label={t('Delete Doctor & Code')}
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </Button>
                                            </div>
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                    </div>

                    {/* Teacher Enrolled Roster - Select Teacher to Link Code & Icon */}
                    <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                    <Layers className="w-4 h-4 text-blue-600" />
                                    <span>{t('Registered Faculty (Select a professor to link code & icon):')}</span>
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {t("Click 'Link Code & Icon' to assign a 2-4 letter code and custom codebase icon.")}
                                </p>
                            </div>

                            <div className="relative w-full sm:w-64">
                                <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <Input
                                    value={searchFilter}
                                    onChange={(e) => setSearchFilter(e.target.value)}
                                    placeholder={t('Search professor by name...')}
                                    className="pr-9 h-9 text-xs"
                                />
                            </div>
                        </div>

                        <div className="border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden bg-white dark:bg-[#0F172A] shadow-xs">
                            <div className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                                {allManageableTeachers.map((tItem) => {
                                    const deletedRaw = getDeletedBuiltinProfessors();
                                    const deletedUpper = deletedRaw.map(d => (d || '').toUpperCase());
                                    const customMatch = Object.entries(customCodes).find(([c, val]) => val.name === tItem.name || val.id === tItem.id)?.[0];
                                    const itemCloudCode = ((tItem as any).code || '').trim().toUpperCase() || null;
                                    const defaultFallback = (tItem.name.includes('فاروق') && !deletedUpper.includes('VV')) ? 'VV' : 
                                                           (tItem.name.includes('خليل') && !deletedUpper.includes('VX')) ? 'VX' : null;
                                    const linkedCode = customMatch || itemCloudCode || defaultFallback;
                                    return (
                                        <div key={tItem.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-[#131C2E] transition-colors">
                                            <div className="flex items-center gap-3">
                                                <Avatar className="h-12 w-12 rounded-xl border border-slate-200 dark:border-[#1E293B]">
                                                    <AvatarImage src={tItem.pfp} />
                                                    <AvatarFallback className="font-bold text-xs">{tItem.name.slice(0, 2)}</AvatarFallback>
                                                </Avatar>
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-bold text-sm text-slate-900 dark:text-white">{tItem.name}</span>
                                                        {linkedCode ? (
                                                            <Badge className="bg-[#2563EB] text-white font-mono text-[10px] px-2 py-0 tabular-nums">
                                                                {t('Code:')} {linkedCode}
                                                            </Badge>
                                                        ) : (
                                                            <Badge variant="outline" className="text-slate-500 text-[10px] px-2 py-0">
                                                                {t('Unlinked')}
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-slate-500 mt-0.5">{tItem.subject} · {tItem.email}</p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            className="h-9 px-3 text-xs font-bold border-slate-300 dark:border-[#1E293B] dark:bg-[#131C2E] text-[#F59E0B] gap-1.5 rounded-xl"
                                                            title={t('Info & Student Code Tracker')}
                                                        >
                                                            <MoreVertical className="w-4 h-4" />
                                                            <span>Info</span>
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent align="end" className="bg-[#0F172A] border-[#1E293B] text-slate-100 p-1 rounded-xl">
                                                        <DropdownMenuItem
                                                            onClick={() => {
                                                                setInfoTeacher({ ...tItem, code: linkedCode });
                                                                setIsInfoModalOpen(true);
                                                            }}
                                                            className="gap-2 cursor-pointer text-xs font-bold text-[#3B82F6] focus:text-blue-300 focus:bg-[#131C2E] p-2 rounded-lg"
                                                        >
                                                            <Info className="w-4 h-4 text-[#3B82F6]" />
                                                            <span>Info (عدد وحسابات الطلاب المربوطة)</span>
                                                        </DropdownMenuItem>
                                                        <DropdownMenuItem
                                                            onClick={() => handleOpenExtendModal({ ...tItem, code: linkedCode })}
                                                            className="gap-2 cursor-pointer text-xs font-bold text-[#F59E0B] focus:text-amber-300 focus:bg-[#131C2E] p-2 rounded-lg mt-1"
                                                        >
                                                            <Sparkles className="w-4 h-4 text-[#F59E0B]" />
                                                            <span>Extend Code Limit (توسيع حد الأكواد)</span>
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>

                                                <Button
                                                    onClick={() => handleOpenMappingForTeacher(tItem)}
                                                    className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold gap-1.5 h-9 px-4 rounded-xl shadow-xs"
                                                >
                                                    <Link2 className="w-3.5 h-3.5" />
                                                    <span>{linkedCode ? t('Edit Link') : t('Link Code & Icon')}</span>
                                                </Button>

                                                <Button
                                                    variant="ghost"
                                                    onClick={() => handleDeleteMapping(linkedCode || tItem.id, tItem.id, tItem.name, tItem.email)}
                                                    className="h-9 px-2.5 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-xl transition-colors cursor-pointer"
                                                    title={t('Delete Doctor & Facility Account')}
                                                    aria-label={t('Delete Doctor & Facility Account')}
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </Button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* TAB 2: Create Teacher Account */}
            {activeTab === 'create' && (
                <Card className="border border-slate-200 dark:border-[#1E293B] shadow-sm bg-white dark:bg-[#0F172A]">
                    <CardHeader>
                        <CardTitle className="text-lg font-bold text-slate-900 dark:text-white">{t('New Professor Account Details')}</CardTitle>
                        <CardDescription className="text-xs text-slate-500">{t('Create and activate a new faculty account in the database.')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <FormProvider {...form}>
                            <form onSubmit={form.handleSubmit(onSubmitNewTeacher)} className="space-y-6">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-2">
                                        <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">{t('Full Doctor Name')}</Label>
                                        <Input {...form.register('name')} placeholder="Dr. Mohamed Abdallah" className="h-10 text-xs" />
                                        {form.formState.errors.name && <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>}
                                    </div>
                                    <div className="space-y-2">
                                        <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">{t('Academic Email')}</Label>
                                        <Input type="email" {...form.register('email')} placeholder="dr.mohamed@university.edu" className="h-10 text-xs" />
                                        {form.formState.errors.email && <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>}
                                    </div>
                                    <div className="space-y-2">
                                        <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">{t('Password')}</Label>
                                        <Input type="password" {...form.register('password')} placeholder="6+ characters" className="h-10 text-xs" />
                                        {form.formState.errors.password && <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>}
                                    </div>

                                    {/* Optional Initial Join Code (teacher can change anytime from their own account) */}
                                    <div className="space-y-2">
                                        <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                            كود انضمام الطلاب المبدئي (اختياري — يمكن للأستاذ تعديله بنفسه لاحقاً)
                                        </Label>
                                        <Input
                                            {...form.register('initialCode')}
                                            maxLength={4}
                                            placeholder="مثال: PHYS أو VV (اختياري)"
                                            className="h-10 text-xs font-mono uppercase tracking-widest"
                                            dir="ltr"
                                        />
                                        {form.formState.errors.initialCode && <p className="text-xs text-destructive">{form.formState.errors.initialCode.message}</p>}
                                    </div>

                                    {/* Optional Profile Picture (No default picture forced) */}
                                    <div className="space-y-2 md:col-span-2">
                                        <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                            الصورة الشخصية (اختياري — بدون صورة افتراضية، يرفعها الأستاذ بنفسه)
                                        </Label>
                                        <div className="flex items-center gap-3">
                                            <Avatar className="h-11 w-11 rounded-xl border border-slate-200 shrink-0">
                                                {pfpUrl ? <AvatarImage src={pfpUrl} /> : null}
                                                <AvatarFallback className="text-xs font-bold">بدون</AvatarFallback>
                                            </Avatar>
                                            <Input 
                                                value={pfpUrl || ''} 
                                                onChange={(e) => {
                                                    form.setValue('profilePictureUrl', e.target.value, { shouldValidate: true });
                                                }}
                                                onBlur={(e) => {
                                                    const clean = normalizeImagePath(e.target.value);
                                                    form.setValue('profilePictureUrl', clean, { shouldValidate: true });
                                                }}
                                                placeholder="اتركه فارغاً لإنشاء الحساب بدون صورة افتراضية"
                                                className="h-10 text-xs font-mono"
                                                dir="ltr"
                                            />
                                            <CldUploadButton uploadPreset="teachers_preset" onSuccess={handlePfpUpload} className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 h-10 px-3 shrink-0 inline-flex items-center justify-center rounded-xl text-xs font-bold transition-colors">
                                                <UploadCloud className="w-3.5 h-3.5 ml-1" /> {t('Upload')}
                                            </CldUploadButton>
                                        </div>
                                    </div>
                                </div>

                                {/* Hero Cover Banner */}
                                <div className="space-y-2">
                                    <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">صورة الغلاف / البانر (اختياري)</Label>
                                    <Input 
                                        {...form.register('heroImageUrl')}
                                        placeholder="اتركه فارغاً ليضبطه الأستاذ بنفسه لاحقاً"
                                        className="h-10 text-xs font-mono"
                                        dir="ltr"
                                    />
                                </div>
                                
                                {/* Custom Subject (Optional) */}
                                <div className="space-y-2">
                                    <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">{t('Subject & Specialization')} (اختياري)</Label>
                                    <Controller name="subjects" control={form.control} render={({ field }) => (
                                        <div className="space-y-2">
                                            <Input
                                                value={(field.value || []).join(', ')}
                                                onChange={(e) => {
                                                    const vals = e.target.value.split(',').map(s => s.trim()).filter(Boolean);
                                                    field.onChange(vals);
                                                }}
                                                placeholder="مثال: الفيزياء، التشريح... (اختياري)"
                                                className="h-10 text-xs"
                                            />
                                        </div>
                                    )} />
                                </div>

                                {/* University Academic Stage / Year (Optional) */}
                                <div className="space-y-2">
                                    <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">{t('Target University Years / Grades')} (اختياري)</Label>
                                    <Controller name="gradesTaught" control={form.control} render={({ field }) => {
                                        const selectedGrades = field.value || [];
                                        return (
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <Button variant="outline" className="w-full justify-start text-xs border-slate-200 dark:border-slate-800">
                                                    {selectedGrades.length > 0 ? `${selectedGrades.length} selected` : t('Target University Years / Grades')}
                                                </Button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent className="w-72 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800" align="start">
                                                {UNIVERSITY_GRADES.map(g => (
                                                    <DropdownMenuCheckboxItem key={g} checked={selectedGrades.includes(g)} onCheckedChange={(c) => {
                                                        const newVals = c ? [...selectedGrades, g] : selectedGrades.filter(v => v !== g);
                                                        field.onChange(newVals);
                                                    }}>{g}</DropdownMenuCheckboxItem>
                                                ))}
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                        );
                                    }} />
                                </div>

                                <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold h-11 text-sm rounded-xl shadow-md shadow-blue-600/20" disabled={isSubmitting}>
                                    {isSubmitting ? t('Submitting...') : t('Create Faculty Account')}
                                </Button>
                            </form>
                        </FormProvider>
                    </CardContent>
                </Card>
            )}

            {/* MODAL: Link Doctor Account to 2-4 Letter Code & Codebase Custom Icon */}
            <Dialog open={isMappingModalOpen} onOpenChange={setIsMappingModalOpen}>
                <DialogContent className="max-w-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto" dir={i18n.language === 'ar' ? 'rtl' : 'ltr'}>
                    <DialogHeader className="space-y-2 text-start">
                        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Link2 className="w-5 h-5 text-blue-600" />
                            <span>{t('Link Professor to Code & Custom Icon')}</span>
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-500">
                            {t('Selected Professor:')} <strong className="text-slate-900 dark:text-white">{selectedTeacherForMapping?.name}</strong>
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleSaveMapping} className="space-y-4 py-2">
                        {/* 1. Code Input (2-4 uppercase characters) */}
                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between">
                                <span>{t('Doctor Code (2-4 Uppercase Letters)')}</span>
                                <span className="text-[10px] text-blue-600 font-mono">2-4 Capital Letters (e.g. VV / VX / PHYS / MATH)</span>
                            </Label>
                            <Input
                                value={mappingCode}
                                maxLength={4}
                                onChange={(e) => {
                                    setMappingCode(e.target.value.toUpperCase());
                                    setMappingError('');
                                }}
                                required
                                placeholder="PHYS"
                                className="h-12 text-xl font-mono font-black uppercase tracking-widest text-center border-slate-300 dark:border-slate-700 focus:border-blue-600"
                                style={{ textTransform: 'uppercase' }}
                            />
                            {mappingError && <p className="text-xs text-red-600 font-bold text-center">{mappingError}</p>}
                        </div>

                        {/* 2. App Name */}
                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold">{t('Platform Name for Students')}</Label>
                            <Input
                                value={mappingAppNameAr}
                                onChange={(e) => setMappingAppNameAr(e.target.value)}
                                placeholder="Dr. Waleed Farouk Portal [VV]"
                                className="text-xs h-10"
                            />
                        </div>

                        {/* 3. Custom Codebase Image Path Input with Live Visual Preview */}
                        <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <Label className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between">
                                <span className="flex items-center gap-2">
                                    <ImageIcon className="w-4 h-4 text-blue-600" />
                                    <span>{t('Image / Icon Path or Filename:')}</span>
                                </span>
                                <span className="text-[10px] text-blue-600 dark:text-[#3B82F6] font-mono">
                                    /icons/professors/
                                </span>
                            </Label>
                            <Input
                                value={mappingSelectedIconPath}
                                onChange={(e) => setMappingSelectedIconPath(e.target.value)}
                                onBlur={(e) => setMappingSelectedIconPath(normalizeImagePath(e.target.value))}
                                placeholder="387869340_817871683671250_6351633986100870309_n.jpg or /icons/professors/..."
                                className="h-11 text-sm font-mono text-left bg-white dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B]"
                                dir="ltr"
                            />
                            
                            {/* Live Visual Preview Box */}
                            {mappingSelectedIconPath ? (
                                <div className="flex items-center gap-3 p-3 rounded-xl bg-white dark:bg-[#090D16] border border-blue-500/30">
                                    <div className="w-14 h-14 rounded-xl overflow-hidden border-2 border-blue-500/40 bg-slate-100 dark:bg-[#131C2E] shrink-0 shadow-xs">
                                        <img
                                            src={normalizeImagePath(mappingSelectedIconPath)}
                                            alt="Live Preview"
                                            className="w-full h-full object-cover"
                                            onError={(e) => {
                                                (e.currentTarget as any).src = DEFAULT_CUSTOM_PROFESSOR_IMAGE;
                                            }}
                                        />
                                    </div>
                                    <div className="text-xs space-y-1 overflow-hidden">
                                        <div className="flex items-center gap-1.5 text-blue-600 dark:text-[#3B82F6] font-bold">
                                            <span>✓ معاينة الصورة المباشرة (Active Image Preview)</span>
                                        </div>
                                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                            المسار المعتمد: {normalizeImagePath(mappingSelectedIconPath)}
                                        </p>
                                    </div>
                                </div>
                            ) : null}

                            <p className="text-[11px] text-slate-500 leading-relaxed">
                                يمكنك كتابة اسم الملف مباشرة (مثل <code>387869340_...jpg</code>) أو المسار (<code>/icons/professors/...</code>). يتم تحويله وضبطه تلقائياً.
                            </p>
                        </div>

                        {/* 4. Assign Custom Theme Option */}
                        <div className="space-y-2 p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <Label className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                <Layers className="w-4 h-4 text-purple-500" />
                                <span>{t('Assign Automatically Unlocked Theme:')}</span>
                            </Label>
                            <select
                                value={mappingAssignedThemeId}
                                onChange={(e) => setMappingAssignedThemeId(e.target.value)}
                                className="h-11 text-xs w-full rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-white font-sans"
                            >
                                <option value="prof_custom">⭐ {t("Professor's Own Custom Theme (ثيم الأستاذ المخصص - يصممه بنفسه)")}</option>
                                <option value="default">{t('Mol5saty Royal Blue (Global Default)')}</option>
                                <option value="theme_emerald">{t('Academic Emerald Green (Global Default)')}</option>
                                {libraryThemes.map((theme) => (
                                    <option key={theme.id} value={theme.themeClass || theme.id}>
                                        {theme.themeTitle || theme.title || theme.id} ({theme.themeClass || theme.id})
                                    </option>
                                ))}
                            </select>
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                                {t('When students add or click on this doctor, their profile theme will change automatically to this selection.')}
                            </p>
                        </div>

                        <DialogFooter className="pt-2 gap-2 flex-col-reverse sm:flex-row">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setIsMappingModalOpen(false)}
                                className="text-xs px-4"
                            >
                                {t('Cancel')}
                            </Button>
                            <Button
                                type="submit"
                                className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-6 shadow-md shadow-blue-600/20"
                            >
                                {t('Save & Confirm Branding')}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
            {/* CODE EXTENSION MODAL */}
            <Dialog open={isExtendModalOpen} onOpenChange={setIsExtendModalOpen}>
                <DialogContent className="bg-[#0F172A] border-[#1E293B] text-white rounded-3xl p-6 max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-white text-lg font-bold flex items-center gap-2">
                            <Sparkles className="w-5 h-5 text-[#F59E0B]" />
                            <span>توسيع حد الأكواد اليومي للأستاذ</span>
                        </DialogTitle>
                        <DialogDescription className="text-slate-400 text-xs">
                            منح حصص إضافية من الأكواد للأستاذ {selectedTeacherForExtend?.name}. سيتم ترحيل الفائض غير المستخدم لليوم التالي.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleSaveCodeExtension} className="space-y-4 pt-2">
                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-slate-200">العدد الإضافي المطلوب (مثل +100 أو +500)</Label>
                            <Input
                                type="number"
                                min="1"
                                max="5000"
                                value={extendAmount}
                                onChange={(e) => setExtendAmount(Number(e.target.value))}
                                className="bg-[#090D16] border-[#1E293B] text-white text-sm rounded-xl h-11 font-mono font-bold tabular-nums"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-slate-200">ملاحظات أو سبب التوسيع (اختياري)</Label>
                            <Textarea
                                value={extendNotes}
                                onChange={(e) => setExtendNotes(e.target.value)}
                                placeholder="مثال: بناءً على طلب الأستاذ لموسم المراجعات النهائية..."
                                className="bg-[#090D16] border-[#1E293B] text-white text-xs rounded-xl"
                            />
                        </div>

                        <DialogFooter className="pt-3">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setIsExtendModalOpen(false)}
                                className="border-[#1E293B] bg-[#131C2E] text-slate-300 text-xs rounded-xl h-11 cursor-pointer"
                            >
                                إلغاء
                            </Button>
                            <Button
                                type="submit"
                                disabled={isExtending}
                                className="bg-[#2563EB] hover:bg-[#3B82F6] text-white font-bold text-xs rounded-xl h-11 px-5 shadow-lg shadow-blue-500/20 cursor-pointer"
                            >
                                {isExtending ? 'جاري الحفظ...' : 'تأكيد منح الأكواد'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Teacher Info Modal */}
            <TeacherInfoModal
                isOpen={isInfoModalOpen}
                onClose={() => {
                    setIsInfoModalOpen(false);
                    setInfoTeacher(null);
                }}
                teacher={infoTeacher}
                allStudents={cloudStudents || []}
            />

            {/* CONFIRMATION MODAL: Teacher Account Created */}
            <Dialog open={Boolean(createdTeacherConfirm)} onOpenChange={(open) => !open && setCreatedTeacherConfirm(null)}>
                <DialogContent className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1E293B] rounded-3xl p-6 max-w-md" dir="rtl">
                    <DialogHeader className="space-y-2 text-start">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-1">
                            <CheckCircle className="w-7 h-7 text-emerald-500" />
                        </div>
                        <DialogTitle className="text-lg font-black text-slate-900 dark:text-white">
                            تم إنشاء وتأكيد حساب الأستاذ بنجاح
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-600 dark:text-slate-400">
                            الحساب مفعّل الآن ويمكن للأستاذ تسجيل الدخول من هاتفه وتعديل بياناته وصورته وكود الطلاب بالكامل.
                        </DialogDescription>
                    </DialogHeader>

                    {createdTeacherConfirm && (
                        <div className="space-y-2.5 p-4 rounded-2xl bg-slate-50 dark:bg-[#090D16] border border-slate-200 dark:border-[#1E293B] text-xs">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">الاسم:</span>
                                <span className="font-bold text-slate-900 dark:text-white">{createdTeacherConfirm.name}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">البريد الإلكتروني:</span>
                                <span className="font-mono font-bold text-blue-600 dark:text-blue-400" dir="ltr">{createdTeacherConfirm.email}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">كود الانضمام للطلاب:</span>
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                    {createdTeacherConfirm.code ? `[${createdTeacherConfirm.code}]` : 'يضبطه الأستاذ بنفسه من حسابه'}
                                </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">الصورة الشخصية:</span>
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    {createdTeacherConfirm.hasPicture ? 'تم رفع صورة' : 'بدون صورة افتراضية (يرفعها الأستاذ بنفسه)'}
                                </span>
                            </div>
                        </div>
                    )}

                    <DialogFooter className="pt-2">
                        <Button
                            type="button"
                            onClick={() => setCreatedTeacherConfirm(null)}
                            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl h-11 cursor-pointer"
                        >
                            تم التأكيد
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* CONFIRMATION MODAL: Full Cascade Delete Teacher */}
            <Dialog open={Boolean(pendingDeleteTeacher)} onOpenChange={(open) => !open && !isDeletingTeacher && setPendingDeleteTeacher(null)}>
                <DialogContent className="bg-white dark:bg-[#0F172A] border border-red-200 dark:border-red-900/60 rounded-3xl p-6 max-w-md" dir="rtl">
                    <DialogHeader className="space-y-2 text-start">
                        <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center mb-1">
                            <Trash2 className="w-6 h-6 text-red-500" />
                        </div>
                        <DialogTitle className="text-lg font-black text-slate-900 dark:text-white">
                            تأكيد الحذف الكامل لحساب الأستاذ
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            سيتم حذف الأستاذ <strong className="text-slate-900 dark:text-white">{pendingDeleteTeacher?.teacherName || pendingDeleteTeacher?.code}</strong> نهائياً مع <strong className="text-red-500">جميع كورساته، مجموعاته، أكواده، ملفاته، كود الانضمام، وحساب الدخول الخاص به</strong> ولا يمكن التراجع عن هذا الإجراء.
                        </DialogDescription>
                    </DialogHeader>

                    <DialogFooter className="pt-3 gap-2 flex-col-reverse sm:flex-row">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={isDeletingTeacher}
                            onClick={() => setPendingDeleteTeacher(null)}
                            className="rounded-xl h-11 text-xs cursor-pointer"
                        >
                            إلغاء
                        </Button>
                        <Button
                            type="button"
                            disabled={isDeletingTeacher}
                            onClick={executeConfirmDeleteTeacher}
                            className="bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl h-11 px-5 text-xs cursor-pointer"
                        >
                            {isDeletingTeacher ? 'جارٍ مسح جميع بيانات الأستاذ...' : 'نعم، احذف الأستاذ وجميع بياناته نهائياً'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
