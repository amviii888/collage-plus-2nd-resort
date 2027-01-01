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
  Layers, 
  ShieldCheck, 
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
  unmarkDeletedBuiltinProfessor,
  saveAdminTeacherCodeMapping, 
  saveTeacherCodeMappingToCloudAndLocal,
  deleteAdminTeacherCodeMapping,
  deleteProfessorCompletely,
  normalizeImagePath,
  DEFAULT_CUSTOM_PROFESSOR_IMAGE,
  getTeacherCustomAvatar
} from '@/lib/professors-registry';
import { buildAuthHeaders } from '@/lib/admin-client';
import { AppCache } from '@/lib/cache';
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

    // Code mappings state + instant optimistic lists
    const [customCodes, setCustomCodes] = useState<Record<string, ProfessorItem>>({});
    const [localAddedTeachers, setLocalAddedTeachers] = useState<any[]>([]);
    const [localDeletedIds, setLocalDeletedIds] = useState<Set<string>>(new Set());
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

    // Ensure any already-linked active teacher in teachers collection is synced to teacher_codes + public_teachers
    useEffect(() => {
        if (!firestore || !cloudTeachers || cloudTeachers.length === 0) return;
        const deletedRaw = getDeletedBuiltinProfessors();
        const deletedUpper = deletedRaw.map(d => (d || '').toUpperCase());
        cloudTeachers.forEach((t: any) => {
            const rawCode = String(t?.code || t?.teacherCode || '').trim().toUpperCase();
            if (!/^[A-Z0-9]{2,4}$/.test(rawCode)) return;
            if (
                localDeletedIds.has(t.id) ||
                deletedRaw.includes(t.id) ||
                deletedUpper.includes(t.id.toUpperCase()) ||
                deletedUpper.includes(rawCode) ||
                (t.name && (deletedRaw.includes(t.name) || deletedUpper.includes(String(t.name).toUpperCase())))
            ) {
                return;
            }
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
    }, [firestore, cloudTeachers, localDeletedIds]);

    // Unified list combining cloud teachers, optimistic newly created teachers, active built-in professors, and custom code mappings
    const allManageableTeachers = useMemo(() => {
        const list: Array<{
            id: string;
            name: string;
            email?: string;
            code?: string;
            appNameAr?: string;
            assignedThemeId?: string;
            pfp?: string;
            hero?: string;
            subject?: string;
            assistantCode?: string;
            codeUsage?: any;
            extensionHistory?: any[];
        }> = [];
        const deletedRaw = getDeletedBuiltinProfessors();
        const deletedUpper = deletedRaw.map(d => (d || '').toUpperCase());

        const isDeleted = (id?: string, name?: string, code?: string) => {
            if (id && localDeletedIds.has(id)) return true;
            if (id && (deletedRaw.includes(id) || deletedUpper.includes(id.toUpperCase()))) return true;
            if (name && (deletedRaw.includes(name) || deletedUpper.includes(name.toUpperCase()))) return true;
            if (code && (deletedRaw.includes(code) || deletedUpper.includes(code.toUpperCase()))) return true;
            return false;
        };

        // 1. Add cloud + optimistically created registered teachers
        const mergedCloudTeachers = [...localAddedTeachers];
        if (cloudTeachers) {
            cloudTeachers.forEach((ct: any) => {
                if (!mergedCloudTeachers.some((m) => m.id === ct.id)) {
                    mergedCloudTeachers.push(ct);
                }
            });
        }

        if (mergedCloudTeachers.length > 0) {
            mergedCloudTeachers.forEach((t: any) => {
                const cloudCode = (t.code || t.teacherCode || '').trim().toUpperCase();
                const custom = Object.values(customCodes).find(c => c.id === t.id || c.name === t.name || (cloudCode && c.code === cloudCode));
                const effectiveCode = (custom?.code || cloudCode || '').trim().toUpperCase();
                if (isDeleted(t.id, t.name, effectiveCode)) return;
                const rawPfp = custom?.avatarUrl || custom?.appIconPath || t.profilePictureUrl || t.avatarUrl || getTeacherCustomAvatar(t.id || t.name);
                list.push({
                    id: t.id,
                    name: t.name,
                    email: t.email,
                    code: effectiveCode || undefined,
                    appNameAr: custom?.appNameAr || t.appNameAr || (effectiveCode ? `منصة ${t.name} [${effectiveCode}]` : undefined),
                    assignedThemeId: custom?.assignedThemeId || t.assignedThemeId || 'default',
                    pfp: normalizeImagePath(rawPfp),
                    hero: normalizeImagePath(custom?.heroImageUrl || t.heroImageUrl),
                    subject: Array.isArray(t.subjects) && t.subjects.length ? t.subjects.join(', ') : (t.subject || custom?.subjectAr || 'General'),
                    assistantCode: t.assistantCode,
                    codeUsage: t.codeUsage,
                    extensionHistory: t.extensionHistory,
                });
            });
        }

        // 2. Add active built-in professors if not already present
        getActiveRegisteredProfessors().forEach(p => {
            if (!p) return;
            if (isDeleted(p.id, p.name, p.code)) return;
            const pCode = (p.code || '').trim().toUpperCase();
            if (!list.some(item => item.name === p.name || item.id === p.id || (pCode && item.code === pCode))) {
                const custom = Object.values(customCodes).find(c => c.id === p.id || c.name === p.name || (pCode && c.code === pCode));
                const effectiveCode = (custom?.code || pCode || '').trim().toUpperCase();
                const codeSlug = (effectiveCode || 'prof').toLowerCase();
                const rawPfp = custom?.avatarUrl || custom?.appIconPath || p.avatarUrl || p.appIconPath || getTeacherCustomAvatar(p.id || p.name || p.code);
                list.push({
                    id: p.id || pCode || String(Math.random()),
                    name: p.name || 'أستاذ مادة',
                    email: `${codeSlug}@faculty.mol5saty.com`,
                    code: effectiveCode || undefined,
                    appNameAr: custom?.appNameAr || p.appNameAr || (effectiveCode ? `منصة ${p.name} [${effectiveCode}]` : undefined),
                    assignedThemeId: custom?.assignedThemeId || p.assignedThemeId || 'default',
                    pfp: normalizeImagePath(rawPfp),
                    hero: normalizeImagePath(custom?.heroImageUrl || p.heroImageUrl),
                    subject: custom?.subjectAr || p.subjectAr || 'عام'
                });
            }
        });

        // 3. Merge any standalone mapped doctor codes not already matched above
        Object.entries(customCodes).forEach(([rawCode, prof]) => {
            if (!prof) return;
            const effectiveCode = (prof.code || rawCode || '').trim().toUpperCase();
            if (isDeleted(prof.id, prof.name, effectiveCode)) return;
            const alreadyInList = list.some(item =>
                item.id === prof.id ||
                item.name === prof.name ||
                (effectiveCode && item.code === effectiveCode)
            );
            if (!alreadyInList) {
                const rawPfp = prof.avatarUrl || prof.appIconPath || getTeacherCustomAvatar(prof.id || prof.name || effectiveCode);
                list.push({
                    id: prof.id || `teacher_${effectiveCode.toLowerCase()}`,
                    name: prof.name || 'أستاذ مادة',
                    email: `${(effectiveCode || 'prof').toLowerCase()}@faculty.mol5saty.com`,
                    code: effectiveCode || undefined,
                    appNameAr: prof.appNameAr || (effectiveCode ? `منصة ${prof.name} [${effectiveCode}]` : undefined),
                    assignedThemeId: prof.assignedThemeId || 'default',
                    pfp: normalizeImagePath(rawPfp),
                    hero: normalizeImagePath(prof.heroImageUrl),
                    subject: prof.subjectAr || 'عام',
                });
            }
        });

        if (searchFilter.trim()) {
            const q = searchFilter.toLowerCase().trim();
            return list.filter(item =>
                item.name.toLowerCase().includes(q) ||
                item.subject?.toLowerCase().includes(q) ||
                item.email?.toLowerCase().includes(q) ||
                item.code?.toLowerCase().includes(q)
            );
        }

        return list;
    }, [cloudTeachers, localAddedTeachers, localDeletedIds, customCodes, searchFilter, refreshKey]);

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
            setMappingSelectedIconPath(normalizeImagePath(teacher.pfp || getTeacherCustomAvatar(teacher.id || teacher.name) || ''));
            setMappingHeroUrl(teacher.hero || '');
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
            const headers = await buildAuthHeaders(auth, {
                'Content-Type': 'application/json',
                'X-Requested-With': 'Mol5satyClient',
            });

            const res = await fetch('/api/admin/delete-teacher', {
                method: 'POST',
                headers,
                credentials: 'include',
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

            if (code) {
                await deleteProfessorCompletely(code, firestore);
            }
            if (teacherId && teacherId !== code) {
                await deleteProfessorCompletely(teacherId, firestore);
            }
            if (teacherName) {
                await deleteProfessorCompletely(teacherName, firestore);
            }

            // Immediately remove from UI & invalidate Firestore collection cache
            if (teacherId) {
                setLocalDeletedIds((prev) => {
                    const next = new Set(prev);
                    next.add(teacherId);
                    return next;
                });
                setLocalAddedTeachers((prev) => prev.filter((item) => item.id !== teacherId));
            }
            AppCache.clear('coll_teachers');
            AppCache.clear('query_teachers');
            AppCache.clear('coll_teacher_codes');
            AppCache.clear('coll_public_teachers');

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
        if (!auth.currentUser || auth.currentUser.isAnonymous) {
            toast({
                variant: 'destructive',
                title: 'Session Required',
                description: 'Please sign in with your admin account first before creating a teacher account.',
            });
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

        // Check duplicate code against active teachers BEFORE creating the Firebase Auth user
        if (cleanInitialCode) {
            const conflicting = allManageableTeachers.find(
                (item) => (item.code || '').trim().toUpperCase() === cleanInitialCode
            );
            if (conflicting) {
                toast({
                    variant: 'destructive',
                    title: 'كود الانضمام مستخدم بالفعل',
                    description: `الكود [${cleanInitialCode}] مرتبط حالياً بالدكتور ${conflicting.name}. اختر كوداً آخر أو اتركه فارغاً.`,
                });
                return;
            }
        }

        setIsSubmitting(true);
        const basicPlan = teacherPlans.find(p => p.id === 'basic');
        let secondaryApp: any = null;
        let secondaryAuth: any = null;

        try {
            const { initializeApp, deleteApp } = await import('firebase/app');
            const { getAuth, createUserWithEmailAndPassword, signOut } = await import('firebase/auth');
            const { firebaseConfig } = await import('@/firebase/config');

            const appName = `temp-teacher-register-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            try {
                secondaryApp = initializeApp(firebaseConfig, appName);
                secondaryAuth = getAuth(secondaryApp);
            } catch (initErr) {
                console.error("Secondary app init failed:", initErr);
                throw new Error('تعذر تهيئة جلسة التسجيل المنفصلة. أعد تحميل الصفحة وحاول مجدداً.');
            }

            let teacherId: string;
            try {
                const userCredential = await createUserWithEmailAndPassword(secondaryAuth, data.email.trim(), data.password);
                teacherId = userCredential.user.uid;
            } finally {
                if (secondaryAuth) {
                    await signOut(secondaryAuth).catch(() => {});
                }
                if (secondaryApp) {
                    await deleteApp(secondaryApp).catch(() => {});
                }
            }

            // Clear any stale delete tombstone so the new teacher/code is never filtered out
            unmarkDeletedBuiltinProfessor([teacherId, data.name.trim(), cleanInitialCode]);
            setLocalDeletedIds((prev) => {
                if (!prev.has(teacherId)) return prev;
                const next = new Set(prev);
                next.delete(teacherId);
                return next;
            });

            const assistantCode = 'ASST' + Math.random().toString(36).substring(2, 8).toUpperCase();
            const finalPfp = normalizeImagePath(data.profilePictureUrl || '');
            const finalHero = normalizeImagePath(data.heroImageUrl || '');
            const finalSubjects = (data.subjects || []).map(s => s.trim()).filter(Boolean);
            const finalGrades = (data.gradesTaught || []).filter(Boolean);
            const createdIso = new Date().toISOString();

            const newTeacherPayload = {
                id: teacherId,
                uid: teacherId,
                name: data.name.trim(),
                email: data.email.trim(),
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
                createdAt: createdIso,
            };

            const teacherRef = doc(firestore, 'teachers', teacherId);
            await setDoc(teacherRef, newTeacherPayload);

            const userRef = doc(firestore, 'users', teacherId);
            await setDoc(userRef, {
                uid: teacherId,
                email: data.email.trim(),
                name: data.name.trim(),
                role: 'teacher',
                teacherId,
                profilePictureUrl: finalPfp,
                createdAt: createdIso,
            });

            await setDoc(doc(firestore, 'public_teachers', teacherId), {
                id: teacherId,
                name: data.name.trim(),
                code: cleanInitialCode || '',
                teacherCode: cleanInitialCode || '',
                subject: finalSubjects[0] || '',
                subjectAr: finalSubjects[0] || '',
                avatarUrl: finalPfp,
                heroImageUrl: finalHero,
                gradesTaught: finalGrades,
                coursesCount: 0,
                studentsCount: 0,
                updatedAt: createdIso,
            }, { merge: true }).catch(() => {});

            let codeWarning = '';
            if (cleanInitialCode) {
                try {
                    await saveTeacherCodeMappingToCloudAndLocal({
                        id: teacherId,
                        code: cleanInitialCode,
                        name: data.name.trim(),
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
                        appNameAr: `منصة ${data.name.trim()} [${cleanInitialCode}]`,
                        appNameEn: `${data.name.trim()} Portal [${cleanInitialCode}]`,
                        themeColor: '#2563eb',
                        coursesCount: 0,
                        studentsCount: 0,
                        descriptionAr: data.bio || '',
                        descriptionEn: '',
                        assignedThemeId: 'default',
                    }, firestore);
                } catch (codeErr: any) {
                    codeWarning = codeErr?.message || 'تم إنشاء الحساب لكن تعذر ربط الكود تلقائياً، يمكنك ربطه من القائمة.';
                }
            }

            // Immediately reflect newly created teacher in UI & bust cache
            setLocalAddedTeachers((prev) => [newTeacherPayload, ...prev.filter((tItem) => tItem.id !== teacherId)]);
            AppCache.clear('coll_teachers');
            AppCache.clear('query_teachers');
            setCustomCodes({ ...getAdminCustomTeacherCodes() });
            setRefreshKey((prev) => prev + 1);

            setCreatedTeacherConfirm({
                id: teacherId,
                name: data.name.trim(),
                email: data.email.trim(),
                code: cleanInitialCode || undefined,
                hasPicture: Boolean(finalPfp),
            });

            if (codeWarning) {
                toast({ variant: 'destructive', title: 'تم إنشاء الحساب مع تنبيه بالكود', description: codeWarning });
            } else {
                toast({ title: 'تم إنشاء حساب الأستاذ بنجاح ✓', description: `${data.name.trim()} (${data.email.trim()})` });
            }
            form.reset();
            setActiveTab('codes');
        } catch (error: any) {
            const code = error?.code || '';
            let friendlyMessage = error?.message || t('An unknown error occurred.');
            if (code === 'auth/email-already-in-use') {
                friendlyMessage = 'هذا البريد الإلكتروني مسجل مسبقاً في النظام. استخدم بريداً مختلفاً أو احذف الحساب القديم أولاً.';
            } else if (code === 'auth/weak-password') {
                friendlyMessage = 'كلمة المرور ضعيفة جداً. يجب أن تكون 6 أحرف على الأقل.';
            } else if (code === 'auth/invalid-email') {
                friendlyMessage = 'صيغة البريد الإلكتروني غير صحيحة.';
            }
            toast({ variant: 'destructive', title: t('Registration Failed'), description: friendlyMessage });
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
                        <span>{t('Doctors & Teacher Codes Management')}</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                        {t('Manage professor accounts, 2-4 letter join codes, linked students, and code limits.')}
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <Button
                        variant={activeTab === 'codes' ? 'default' : 'outline'}
                        onClick={() => setActiveTab('codes')}
                        className={activeTab === 'codes' ? 'bg-blue-600 text-white font-bold' : ''}
                    >
                        <Link2 className="w-4 h-4 ml-1.5" />
                        <span>{t('Manage Doctors & Codes')}</span>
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

            {/* TAB 1: Unified Doctors & Codes Management */}
            {activeTab === 'codes' && (
                <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                <Smartphone className="w-4 h-4 text-blue-600" />
                                <span>{t('Registered Faculty & Doctor Codes')}</span>
                            </h2>
                            <Badge className="bg-[#2563EB] text-white font-mono text-xs px-2.5 py-0.5 tabular-nums">
                                {allManageableTeachers.length} {t('Doctor(s)')} · {allManageableTeachers.filter(tItem => Boolean(tItem.code)).length} {t('Linked')}
                            </Badge>
                        </div>

                        <div className="relative w-full sm:w-72">
                            <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <Input
                                value={searchFilter}
                                onChange={(e) => setSearchFilter(e.target.value)}
                                placeholder={t('Search by professor name, subject, or code...')}
                                className="pr-9 h-9 text-xs"
                            />
                        </div>
                    </div>

                    {allManageableTeachers.length === 0 ? (
                        <div className="p-8 text-center rounded-2xl border border-dashed border-slate-300 dark:border-[#1E293B] text-xs text-slate-500">
                            {t('No matching doctors found.')}
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {allManageableTeachers.map((tItem) => {
                                const linkedCode = tItem.code || '';
                                return (
                                    <Card key={tItem.id} className="border border-slate-200 dark:border-[#1E293B] shadow-sm hover:shadow-md transition-all bg-white dark:bg-[#0F172A] overflow-hidden">
                                        <CardContent className="p-4 space-y-3">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <Avatar className="h-12 w-12 rounded-xl border border-slate-200 dark:border-[#1E293B] shrink-0">
                                                        <AvatarImage src={tItem.pfp} />
                                                        <AvatarFallback className="font-bold text-xs">{(tItem.name || linkedCode || 'T').slice(0, 2)}</AvatarFallback>
                                                    </Avatar>
                                                    <div className="min-w-0">
                                                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{tItem.name}</h3>
                                                        <p className="text-[11px] text-slate-500 truncate">{tItem.subject}</p>
                                                        {tItem.email && (
                                                            <p className="text-[10px] text-slate-400 truncate font-mono" dir="ltr">{tItem.email}</p>
                                                        )}
                                                    </div>
                                                </div>

                                                {linkedCode ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopy(linkedCode)}
                                                        className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-[#131C2E] border border-blue-200 dark:border-[#1E293B] text-blue-700 dark:text-[#3B82F6] font-mono font-black text-xs flex items-center gap-1 hover:bg-blue-100 dark:hover:bg-[#1E293B] transition-colors tabular-nums shrink-0 cursor-pointer"
                                                        title={t('Copy Doctor Code')}
                                                    >
                                                        {copiedCode === linkedCode ? <Check className="w-3 h-3 text-[#3B82F6]" /> : <Copy className="w-3 h-3" />}
                                                        <span>{linkedCode}</span>
                                                    </button>
                                                ) : (
                                                    <Badge variant="outline" className="text-slate-500 text-[10px] px-2 py-0.5 shrink-0">
                                                        {t('Unlinked')}
                                                    </Badge>
                                                )}
                                            </div>

                                            {tItem.appNameAr && (
                                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-200/80 dark:border-[#1E293B] text-[11px] flex items-center justify-between gap-2">
                                                    <span className="text-slate-600 dark:text-slate-400 shrink-0">{t('Portal Name:')}</span>
                                                    <span className="text-blue-600 dark:text-[#3B82F6] font-semibold truncate">
                                                        {tItem.appNameAr}
                                                    </span>
                                                </div>
                                            )}

                                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#1E293B]">
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            className="h-8 px-2.5 text-xs font-bold border-slate-300 dark:border-[#1E293B] dark:bg-[#131C2E] text-[#F59E0B] gap-1 cursor-pointer"
                                                            title={t('Info, Student Tracker & Code Limit')}
                                                        >
                                                            <MoreVertical className="w-3.5 h-3.5" />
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
                                                    size="sm"
                                                    variant={linkedCode ? 'outline' : 'default'}
                                                    onClick={() => handleOpenMappingForTeacher(tItem)}
                                                    className={linkedCode
                                                        ? 'h-8 text-xs gap-1 border-slate-300 dark:border-slate-700 cursor-pointer'
                                                        : 'h-8 text-xs gap-1 bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer'
                                                    }
                                                >
                                                    {linkedCode ? <Edit className="w-3 h-3" /> : <Link2 className="w-3 h-3" />}
                                                    <span>{linkedCode ? t('Edit Link') : t('Set Code')}</span>
                                                </Button>

                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => handleDeleteMapping(linkedCode || tItem.id, tItem.id, tItem.name, tItem.email)}
                                                    className="h-8 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                                                    title={t('Delete Doctor & Facility Account')}
                                                    aria-label={t('Delete Doctor & Facility Account')}
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </Button>
                                            </div>
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                    )}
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
                                            <CldUploadButton uploadPreset={process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "unsigned_pfp_upload"} onSuccess={handlePfpUpload} className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 h-10 px-3 shrink-0 inline-flex items-center justify-center rounded-xl text-xs font-bold transition-colors">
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

            {/* MODAL: Edit Doctor Code & Portal Settings */}
            <Dialog open={isMappingModalOpen} onOpenChange={setIsMappingModalOpen}>
                <DialogContent className="max-w-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto" dir={i18n.language === 'ar' ? 'rtl' : 'ltr'}>
                    <DialogHeader className="space-y-2 text-start">
                        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Link2 className="w-5 h-5 text-blue-600" />
                            <span>{t('Edit Doctor Code & Portal Settings')}</span>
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
                onExtendLimit={handleOpenExtendModal}
                onEditLink={handleOpenMappingForTeacher}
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
