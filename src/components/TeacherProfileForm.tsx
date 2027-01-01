'use client';

import { useForm, FormProvider, Controller } from 'react-hook-form';
import { safeZodResolver } from '@/lib/zod-compat';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth, useFirestore, useUser } from '@/firebase';
import { AppCache } from '@/lib/cache';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { useToast } from '@/hooks/use-toast';
import type { Teacher } from '@/lib/types';
import { useState, useEffect } from 'react';
import { subjects as defaultSubjects } from '@/lib/subjects';
import { grades as defaultGrades } from '@/lib/data';
import { Checkbox } from './ui/checkbox';
import { CldUploadButton } from 'next-cloudinary';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { UploadCloud, Key, CheckCircle, ShieldCheck, Plus, BookOpen, GraduationCap, Trash2, Mail, Lock, Building2, Loader2 } from 'lucide-react';
import { saveTeacherCodeMappingToCloudAndLocal, saveAdminTeacherCodeMapping, normalizeImagePath, getTeacherCustomAvatar } from '@/lib/professors-registry';
import { uploadFileToCloudinary } from '@/lib/cloudinary';

const profileFormSchema = z.object({
  name: z.string().min(2, { message: 'الاسم يجب أن يكون حرفين على الأقل.' }),
  phoneNumber: z.string().optional(),
  facultyAr: z.string().optional(),
  bio: z.string().max(500, { message: 'النبذة التعريفية لا يمكن أن تتجاوز 500 حرف.' }).optional(),
  profilePictureUrl: z.string().optional().or(z.literal('')),
  heroImageUrl: z.string().optional().or(z.literal('')),
  subjects: z.array(z.string()).optional(),
  gradesTaught: z.array(z.string()).optional(),
});

type ProfileFormValues = z.infer<typeof profileFormSchema>;

interface TeacherProfileFormProps {
  teacher: Teacher;
}

export function TeacherProfileForm({ teacher }: TeacherProfileFormProps) {
  const auth = useAuth();
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingPfp, setIsUploadingPfp] = useState(false);
  const [isUploadingHero, setIsUploadingHero] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  
  // Doctor 2-4 Letter Code State (editable anytime by the teacher)
  const initialDoctorCode = ((teacher as any).code || (teacher as any).teacherCode || (teacher.id && teacher.id.length <= 4 ? teacher.id.toUpperCase() : '')).toUpperCase();
  const [activeDoctorCode, setActiveDoctorCode] = useState(initialDoctorCode);
  const [doctorCodeInput, setDoctorCodeInput] = useState(initialDoctorCode);
  const [isSavingDoctorCode, setIsSavingDoctorCode] = useState(false);
  const [doctorCodeSaved, setDoctorCodeSaved] = useState(false);

  // Custom Subject & Custom Grade Inputs
  const [customSubjectInput, setCustomSubjectInput] = useState('');
  const [customGradeInput, setCustomGradeInput] = useState('');

  // Dynamic Subjects & Grades Lists (Merging Defaults + Teacher Existing + Custom User Inputs)
  const [availableSubjects, setAvailableSubjects] = useState<string[]>(() => {
    return Array.from(new Set([...defaultSubjects, ...(teacher.subjects || [])]));
  });

  const [availableGrades, setAvailableGrades] = useState<string[]>(() => {
    return Array.from(new Set([...defaultGrades, ...(teacher.gradesTaught || [])]));
  });

  const form = useForm<ProfileFormValues>({
    resolver: safeZodResolver(profileFormSchema),
    defaultValues: {
      name: teacher.name || '',
      phoneNumber: teacher.phoneNumber || '',
      facultyAr: (teacher as any).facultyAr || '',
      bio: teacher.bio || '',
      profilePictureUrl: normalizeImagePath(teacher.profilePictureUrl || (teacher as any).avatarUrl || (teacher.id ? getTeacherCustomAvatar(teacher.id) : '')),
      heroImageUrl: normalizeImagePath(teacher.heroImageUrl || ''),
      subjects: teacher.subjects || [],
      gradesTaught: teacher.gradesTaught || [],
    },
    mode: 'onChange',
  });

  // Re-synchronize form inputs whenever teacher data updates from Firestore
  useEffect(() => {
    if (teacher) {
      const currentTeacherId = teacher.id || user?.uid;
      const pfp = normalizeImagePath(
        teacher.profilePictureUrl || 
        (teacher as any).avatarUrl || 
        (currentTeacherId ? localStorage.getItem(`custom_teacher_avatar_${currentTeacherId}`) : '') ||
        (teacher.id ? getTeacherCustomAvatar(teacher.id) : '')
      );
      const hero = normalizeImagePath(
        teacher.heroImageUrl || 
        (currentTeacherId ? localStorage.getItem(`custom_teacher_hero_${currentTeacherId}`) : '') || 
        ''
      );

      const tSubjects = teacher.subjects || [];
      const tGrades = teacher.gradesTaught || [];

      setAvailableSubjects(prev => Array.from(new Set([...prev, ...tSubjects])));
      setAvailableGrades(prev => Array.from(new Set([...prev, ...tGrades])));

      form.reset({
        name: teacher.name || '',
        phoneNumber: teacher.phoneNumber || '',
        facultyAr: (teacher as any).facultyAr || '',
        bio: teacher.bio || '',
        profilePictureUrl: pfp,
        heroImageUrl: hero,
        subjects: tSubjects,
        gradesTaught: tGrades,
      });

      const code = ((teacher as any).code || (teacher as any).teacherCode || (teacher.id && teacher.id.length <= 4 ? teacher.id.toUpperCase() : '')).toUpperCase();
      if (code) {
        setActiveDoctorCode(code);
        setDoctorCodeInput(code);
      }
    }
  }, [teacher, form, user]);

  // Handle adding custom subject
  const handleAddCustomSubject = () => {
    const trimmed = customSubjectInput.trim();
    if (!trimmed) return;
    if (!availableSubjects.includes(trimmed)) {
      setAvailableSubjects(prev => [...prev, trimmed]);
    }
    const currentSubjects = form.getValues('subjects') || [];
    if (!currentSubjects.includes(trimmed)) {
      form.setValue('subjects', [...currentSubjects, trimmed], { shouldDirty: true, shouldValidate: true });
    }
    setCustomSubjectInput('');
    toast({
      title: 'تمت إضافة المادة المخصصة بنجاح',
      description: `تمت إضافة "${trimmed}" إلى قائمة المواد المتاحة لك.`,
    });
  };

  // Handle adding custom grade
  const handleAddCustomGrade = () => {
    const trimmed = customGradeInput.trim();
    if (!trimmed) return;
    if (!availableGrades.includes(trimmed)) {
      setAvailableGrades(prev => [...prev, trimmed]);
    }
    const currentGrades = form.getValues('gradesTaught') || [];
    if (!currentGrades.includes(trimmed)) {
      form.setValue('gradesTaught', [...currentGrades, trimmed], { shouldDirty: true, shouldValidate: true });
    }
    setCustomGradeInput('');
    toast({
      title: 'تمت إضافة الفرقة/الصف المخصص بنجاح',
      description: `تمت إضافة "${trimmed}" إلى قائمة المراحل المتاحة لك.`,
    });
  };

  const accountEmail = user?.email || teacher.email || '';

  const handleSendPasswordReset = async () => {
    if (!auth || !accountEmail) {
      toast({
        variant: 'destructive',
        title: 'تعذر إرسال الرابط',
        description: 'لا يوجد بريد إلكتروني مرتبط بحسابك حالياً.',
      });
      return;
    }
    setIsSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, accountEmail);
      toast({
        title: 'تم إرسال رابط تغيير كلمة المرور',
        description: `راجع بريدك الإلكتروني (${accountEmail}) لتعيين كلمة مرور جديدة.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'فشل إرسال الرابط',
        description: err?.message || 'حدث خطأ أثناء إرسال رابط إعادة تعيين كلمة المرور.',
      });
    } finally {
      setIsSendingReset(false);
    }
  };

  // Handle explicit doctor code save (with collision check + old code cleanup)
  const handleSaveDoctorCode = async () => {
    const cleanCode = (doctorCodeInput || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,4}$/.test(cleanCode)) {
      toast({
        variant: 'destructive',
        title: 'كود الدكتور غير صالح',
        description: 'يجب أن يتكون كود الدكتور من 2 إلى 4 أحرف إنجليزية أو أرقام (مثل VV أو PHYS أو MATH).',
      });
      return;
    }

    const currentTeacherId = user?.uid || teacher.id || (typeof window !== 'undefined' ? localStorage.getItem('teacherId') : null);
    if (!currentTeacherId || !firestore) {
      toast({
        variant: 'destructive',
        title: 'غير مسجل',
        description: 'يجب تسجيل الدخول لحفظ كود الدكتور.',
      });
      return;
    }

    setIsSavingDoctorCode(true);

    try {
      // Prevent hijacking another teacher's active join code
      const existingCodeSnap = await getDoc(doc(firestore, 'teacher_codes', cleanCode));
      if (existingCodeSnap.exists()) {
        const existingData = existingCodeSnap.data();
        if (existingData?.id && existingData.id !== currentTeacherId) {
          toast({
            variant: 'destructive',
            title: 'هذا الكود مستخدم بالفعل',
            description: 'هذا الكود مستخدم بالفعل لأستاذ آخر، يرجى اختيار كود مختلف.',
          });
          setIsSavingDoctorCode(false);
          return;
        }
      }

      const teacherName = form.getValues('name') || teacher.name || 'أستاذ المادة';
      const teacherSubject = form.getValues('subjects')?.[0] || teacher.subjects?.[0] || 'المقررات الجامعية';
      const teacherFaculty = form.getValues('facultyAr') || (teacher as any).facultyAr || 'الجامعة والكلية';
      const teacherAvatar = normalizeImagePath(form.getValues('profilePictureUrl') || '');
      const teacherHero = normalizeImagePath(form.getValues('heroImageUrl') || '');
      const teacherThemeId = (teacher as any).assignedThemeId || (teacher as any).customTheme?.themeClass || 'default';

      await saveTeacherCodeMappingToCloudAndLocal(
        {
          id: currentTeacherId,
          code: cleanCode,
          name: teacherName,
          titleAr: `أستاذ ${teacherSubject}`,
          titleEn: `Professor of ${teacherSubject}`,
          subjectAr: teacherSubject,
          subjectEn: 'University Courses',
          facultyAr: teacherFaculty,
          facultyEn: 'Faculty & University',
          avatarUrl: teacherAvatar,
          heroImageUrl: teacherHero,
          appIconPath: (teacher as any).appIconPath || '',
          appIconEmoji: (teacher as any).appIconEmoji || '🎓',
          appNameAr: `منصة ${teacherName} [${cleanCode}]`,
          appNameEn: `${teacherName} Portal [${cleanCode}]`,
          themeColor: (teacher as any).themeColor || '#2563eb',
          coursesCount: (teacher as any).coursesCount || 0,
          studentsCount: (teacher as any).studentsCount || 0,
          descriptionAr: form.getValues('bio') || teacher.bio || `البوابة الأكاديمية الرسمية لمحاضرات ${teacherName}.`,
          descriptionEn: `Official academic portal for ${teacherName}.`,
          assignedThemeId: teacherThemeId,
        },
        firestore,
        { previousCode: activeDoctorCode && activeDoctorCode !== cleanCode ? activeDoctorCode : null }
      );

      setActiveDoctorCode(cleanCode);
      setDoctorCodeInput(cleanCode);
      AppCache.clear(`doc_teachers/${currentTeacherId}`);
      setDoctorCodeSaved(true);

      toast({
        title: 'تم تحديث كود الانضمام بنجاح!',
        description: `الكود الجديد المعتمد لطلابك هو [ ${cleanCode} ]${activeDoctorCode && activeDoctorCode !== cleanCode ? ` وتم إلغاء الكود القديم [ ${activeDoctorCode} ]` : ''}.`,
      });

      setTimeout(() => setDoctorCodeSaved(false), 5000);
    } catch (err: any) {
      console.error('Error saving doctor code:', err);
      toast({
        variant: 'destructive',
        title: 'فشل حفظ الكود',
        description: err.message || 'حدث خطأ أثناء حفظ كود الدكتور في السحابة.',
      });
    } finally {
      setIsSavingDoctorCode(false);
    }
  };

  const onSubmit = async (data: ProfileFormValues) => {
    const currentTeacherId = user?.uid || teacher.id || (typeof window !== 'undefined' ? localStorage.getItem('teacherId') : null);
    
    if (!currentTeacherId) {
      toast({
        variant: 'destructive',
        title: 'غير مسجل الدخول',
        description: 'يجب تسجيل الدخول لتحديث ملفك الأكاديمي.',
      });
      return;
    }

    setIsSubmitting(true);
    const finalPfp = normalizeImagePath(data.profilePictureUrl || '');
    const finalHero = normalizeImagePath(data.heroImageUrl || '');
    const finalSubjects = data.subjects || [];
    const finalGrades = data.gradesTaught || [];
    const finalFaculty = (data.facultyAr || '').trim();
    const nowIso = new Date().toISOString();

    const payload = {
      name: data.name.trim(),
      phoneNumber: (data.phoneNumber || '').trim(),
      facultyAr: finalFaculty,
      bio: (data.bio || '').trim(),
      subjects: finalSubjects,
      gradesTaught: finalGrades,
      id: currentTeacherId,
      uid: user?.uid || currentTeacherId,
      ...(accountEmail ? { email: accountEmail } : {}),
      profilePictureUrl: finalPfp,
      avatarUrl: finalPfp,
      heroImageUrl: finalHero,
      updatedAt: nowIso,
    };

    try {
      if (firestore) {
        await setDoc(doc(firestore, 'teachers', currentTeacherId), payload, { merge: true });

        await setDoc(doc(firestore, 'public_teachers', currentTeacherId), {
          id: currentTeacherId,
          ...(activeDoctorCode ? { code: activeDoctorCode, teacherCode: activeDoctorCode } : {}),
          name: payload.name,
          facultyAr: finalFaculty,
          bio: payload.bio,
          descriptionAr: payload.bio || `البوابة الأكاديمية الرسمية لمحاضرات ${payload.name}.`,
          subjects: finalSubjects,
          subjectAr: finalSubjects[0] || 'المقررات الجامعية',
          gradesTaught: finalGrades,
          profilePictureUrl: finalPfp,
          avatarUrl: finalPfp,
          appIconPath: finalPfp,
          heroImageUrl: finalHero,
          updatedAt: nowIso,
        }, { merge: true });

        const targetUserUid = user?.uid || currentTeacherId;
        await setDoc(doc(firestore, 'users', targetUserUid), {
          name: payload.name,
          phoneNumber: payload.phoneNumber,
          profilePictureUrl: finalPfp,
          role: 'teacher',
          teacherId: currentTeacherId,
          updatedAt: nowIso,
        }, { merge: true });

        if (activeDoctorCode) {
          const codeUpdatePayload = {
            id: currentTeacherId,
            code: activeDoctorCode,
            name: payload.name,
            subjectAr: finalSubjects[0] || 'المقررات الجامعية',
            subjectEn: finalSubjects[0] || 'Faculty',
            titleAr: `أستاذ ${finalSubjects[0] || 'المقررات الجامعية'}`,
            titleEn: `Professor of ${finalSubjects[0] || 'Faculty'}`,
            facultyAr: finalFaculty || 'الجامعة والكلية',
            facultyEn: 'Faculty & University',
            profilePictureUrl: finalPfp,
            avatarUrl: finalPfp,
            appIconPath: finalPfp,
            heroImageUrl: finalHero,
            descriptionAr: payload.bio || `البوابة الأكاديمية الرسمية لمحاضرات ${payload.name}.`,
            descriptionEn: `Official academic portal for ${payload.name}.`,
            appNameAr: `منصة ${payload.name} [${activeDoctorCode}]`,
            appNameEn: `${payload.name} Portal [${activeDoctorCode}]`,
            updatedAt: nowIso,
          };
          await setDoc(doc(firestore, 'teacher_codes', activeDoctorCode), codeUpdatePayload, { merge: true });
          saveAdminTeacherCodeMapping({
            id: currentTeacherId,
            code: activeDoctorCode,
            name: payload.name,
            titleAr: codeUpdatePayload.titleAr,
            titleEn: codeUpdatePayload.titleEn,
            subjectAr: codeUpdatePayload.subjectAr,
            subjectEn: codeUpdatePayload.subjectEn,
            facultyAr: codeUpdatePayload.facultyAr,
            facultyEn: codeUpdatePayload.facultyEn,
            avatarUrl: finalPfp,
            heroImageUrl: finalHero,
            appIconPath: finalPfp,
            appIconEmoji: (teacher as any)?.appIconEmoji || '⚡',
            appNameAr: codeUpdatePayload.appNameAr,
            appNameEn: codeUpdatePayload.appNameEn,
            themeColor: (teacher as any)?.themeColor || '#2563eb',
            coursesCount: Number((teacher as any)?.coursesCount || 0),
            studentsCount: Number((teacher as any)?.studentsCount || 0),
            descriptionAr: codeUpdatePayload.descriptionAr,
            descriptionEn: codeUpdatePayload.descriptionEn,
            assignedThemeId: (teacher as any)?.assignedThemeId || 'default',
          });
        }
      }

      if (typeof window !== 'undefined') {
        if (finalPfp) {
          localStorage.setItem(`custom_teacher_avatar_${currentTeacherId}`, finalPfp);
          localStorage.setItem(`custom_teacher_icon_${currentTeacherId}`, finalPfp);
        } else {
          localStorage.removeItem(`custom_teacher_avatar_${currentTeacherId}`);
          localStorage.removeItem(`custom_teacher_icon_${currentTeacherId}`);
        }
        if (finalHero) {
          localStorage.setItem(`custom_teacher_hero_${currentTeacherId}`, finalHero);
        } else {
          localStorage.removeItem(`custom_teacher_hero_${currentTeacherId}`);
        }

        const stored = localStorage.getItem('teacher_accounts');
        if (stored) {
          try {
            const accounts = JSON.parse(stored);
            const updatedAccs = accounts.map((acc: any) => {
              if (acc.id === currentTeacherId) {
                return { ...acc, name: payload.name, profilePictureUrl: finalPfp, heroImageUrl: finalHero };
              }
              return acc;
            });
            localStorage.setItem('teacher_accounts', JSON.stringify(updatedAccs));
          } catch (e) {}
        }
      }

      AppCache.clear(`doc_teachers/${currentTeacherId}`);
      AppCache.clear(`doc_public_teachers/${currentTeacherId}`);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('connected_professors_updated'));
        window.dispatchEvent(new Event('admin_teacher_codes_updated'));
      }

      toast({
        title: 'تم تحديث الملف الأكاديمي بنجاح!',
        description: 'تم حفظ بياناتك وصورتك الشخصية والمواد بنجاح في السحابة.',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'فشل التحديث',
        description: error.message || 'حدث خطأ أثناء حفظ التغييرات.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };
  
  const handlePfpUpload = (result: any) => {
    if (result?.info?.secure_url) {
      form.setValue('profilePictureUrl', result.info.secure_url, { shouldValidate: true, shouldDirty: true });
    }
  };

  const handleHeroUpload = (result: any) => {
    if (result?.info?.secure_url) {
      form.setValue('heroImageUrl', result.info.secure_url, { shouldValidate: true, shouldDirty: true });
    }
  };

  const handlePfpFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingPfp(true);
    try {
      const uploadedUrl = await uploadFileToCloudinary(file, 'teachers/profiles');
      form.setValue('profilePictureUrl', uploadedUrl, { shouldValidate: true, shouldDirty: true });
      toast({
        title: 'تم رفع الصورة الشخصية بنجاح',
        description: 'اضغط على "حفظ التغييرات" لتحديثها لدى جميع الطلاب.',
      });
    } catch (err: any) {
      console.error('Profile picture upload error:', err);
      toast({
        variant: 'destructive',
        title: 'فشل رفع الصورة',
        description: err?.message || 'تعذر رفع الصورة إلى الخادم. يرجى المحاولة مرة أخرى.',
      });
    } finally {
      setIsUploadingPfp(false);
      e.target.value = '';
    }
  };

  const handleHeroFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingHero(true);
    try {
      const uploadedUrl = await uploadFileToCloudinary(file, 'teachers/banners');
      form.setValue('heroImageUrl', uploadedUrl, { shouldValidate: true, shouldDirty: true });
      toast({
        title: 'تم رفع صورة الغلاف بنجاح',
        description: 'اضغط على "حفظ التغييرات" ليظهر الغلاف لدى جميع الطلاب.',
      });
    } catch (err: any) {
      console.error('Hero banner upload error:', err);
      toast({
        variant: 'destructive',
        title: 'فشل رفع الغلاف',
        description: err?.message || 'تعذر رفع صورة الغلاف إلى الخادم. يرجى المحاولة مرة أخرى.',
      });
    } finally {
      setIsUploadingHero(false);
      e.target.value = '';
    }
  };

  const watchedPfp = form.watch('profilePictureUrl');
  const watchedHero = form.watch('heroImageUrl');
  const watchedName = form.watch('name') || teacher.name || 'أستاذ';
  const pfpUrl = normalizeImagePath(watchedPfp || '');

  return (
    <Card className="profile-content-card border-border bg-card text-card-foreground backdrop-blur-xl shadow-xl rounded-3xl">
      <CardHeader dir="rtl" className="border-b border-border/80 pb-5">
        <CardTitle className="text-xl font-black text-foreground flex items-center gap-2">
          <span>تعديل الملف الأكاديمي للمعلم/الدكتور</span>
        </CardTitle>
        <CardDescription className="text-xs text-muted-foreground">
          تحديث معلوماتك الشخصية، المواد والصفوف التي تدرسها، كود الدكتور والصورة الشخصية وصورة البانر.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-6" dir="rtl">
        {/* Doctor 2-4 Letter Code Section (Teacher can change anytime) */}
        <div className="mb-6 p-4 rounded-2xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-blue-600/20 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
                <Key className="w-4 h-4" />
              </div>
              <div>
                <Label className="text-sm font-bold text-foreground">
                  كود انضمام الطلاب الخاص بك (من 2 إلى 4 أحرف أو أرقام)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  يمكنك تعديل كود الانضمام في أي وقت من الكود الأصلي الذي أُنشئ به الحساب؛ يكتبه طلابك للانضمام لمنصتك تلقائياً.
                </p>
              </div>
            </div>
            {activeDoctorCode && (
              <span className="text-xs font-mono font-bold bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 px-2.5 py-1 rounded-xl self-start sm:self-auto border border-blue-300 dark:border-blue-700/50">
                الكود الحالي: [{activeDoctorCode}]
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Input 
              value={doctorCodeInput}
              onChange={(e) => setDoctorCodeInput(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
              placeholder="مثال: VV أو PHYS أو MATH"
              maxLength={4}
              className="h-11 rounded-xl font-mono font-black text-sm uppercase tracking-widest text-center sm:text-right bg-background border-input text-foreground"
            />
            <Button
              type="button"
              onClick={handleSaveDoctorCode}
              disabled={isSavingDoctorCode || !doctorCodeInput.trim()}
              className="h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shrink-0 flex items-center gap-2 px-5 shadow-md shadow-blue-600/20 cursor-pointer"
            >
              {doctorCodeSaved ? (
                <>
                  <CheckCircle className="w-4 h-4 text-[#F59E0B]" />
                  <span>تم التحديث السحابي!</span>
                </>
              ) : isSavingDoctorCode ? (
                <span>جارٍ الحفظ في السحابة...</span>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>{activeDoctorCode ? 'تعديل وحفظ كود الانضمام' : 'حفظ واعتماد كود الانضمام'}</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Account Email & Password Control */}
        {accountEmail && (
          <div className="mb-6 p-4 rounded-2xl bg-muted/40 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">بيانات تسجيل الدخول والأمان</p>
                <p className="text-xs text-muted-foreground font-mono truncate" dir="ltr">{accountEmail}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={handleSendPasswordReset}
              disabled={isSendingReset}
              className="h-10 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{isSendingReset ? 'جارٍ الإرسال...' : 'تغيير كلمة المرور (إرسال رابط)'}</span>
            </Button>
          </div>
        )}

        <FormProvider {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="name" className="text-xs font-bold text-foreground">الاسم الكامل للمعلم / الدكتور</Label>
                <Input id="name" {...form.register('name')} placeholder="مثال: د. أحمد المحمدي" className="bg-background border-input text-foreground h-11 text-sm rounded-xl" />
                {form.formState.errors.name && (
                  <p className="text-xs font-medium text-destructive">{form.formState.errors.name.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="phoneNumber" className="text-xs font-bold text-foreground">رقم الهاتف / الواتساب (اختياري)</Label>
                <Input id="phoneNumber" {...form.register('phoneNumber')} placeholder="01012345678" className="bg-background border-input text-foreground h-11 text-sm rounded-xl" />
                {form.formState.errors.phoneNumber && (
                  <p className="text-xs font-medium text-destructive">{form.formState.errors.phoneNumber.message}</p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="facultyAr" className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-primary" />
                <span>الكلية / الجامعة / التخصص (اختياري)</span>
              </Label>
              <Input
                id="facultyAr"
                {...form.register('facultyAr')}
                placeholder="مثال: كلية الهندسة - جامعة القاهرة"
                className="bg-background border-input text-foreground h-11 text-sm rounded-xl"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="bio" className="text-xs font-bold text-foreground">النبذة التعريفية (Bio)</Label>
              <Textarea
                id="bio"
                {...form.register('bio')}
                className="min-h-[100px] bg-background border-input text-foreground text-xs rounded-xl"
                placeholder="اكتب نبذة مختصرة عن مؤهلاتك ورؤيتك التعليمية..."
              />
              {form.formState.errors.bio && (
                <p className="text-xs font-medium text-destructive">{form.formState.errors.bio.message}</p>
              )}
            </div>

            {/* Profile Picture Section (Optional - no default picture forced) */}
            <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-4">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-sm font-bold text-foreground flex items-center gap-2">
                  <span>الصورة الشخصية للدكتور (اختياري)</span>
                </Label>
                {pfpUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => form.setValue('profilePictureUrl', '', { shouldDirty: true, shouldValidate: true })}
                    className="h-8 px-2.5 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 ml-1" />
                    حذف الصورة
                  </Button>
                )}
              </div>
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <Avatar className="h-20 w-20 shrink-0 border-2 border-primary/50 shadow-md">
                    {pfpUrl ? <AvatarImage src={pfpUrl} /> : null}
                    <AvatarFallback className="bg-primary/10 text-primary text-2xl font-black">
                      {watchedName.trim().charAt(0) || 'أ'}
                    </AvatarFallback>
                </Avatar>
                <div className="space-y-3 w-full">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs text-muted-foreground mb-1 flex items-center gap-1.5">
                        <span>رفع صورة مباشرة من الجهاز</span>
                        {isUploadingPfp && <Loader2 className="w-3 h-3 animate-spin text-blue-500" />}
                      </Label>
                      <Input
                        type="file"
                        accept="image/*"
                        disabled={isUploadingPfp}
                        onChange={handlePfpFileChange}
                        className="bg-background text-xs border-input h-9 rounded-xl text-foreground"
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground mb-1 block">أو رابط صورة مباشرة (URL)</Label>
                      <Input
                        type="text"
                        placeholder="https://... (اتركه فارغاً بدون صورة)"
                        {...form.register('profilePictureUrl')}
                        className="bg-background text-xs border-input h-9 rounded-xl text-foreground"
                      />
                    </div>
                  </div>
                  {typeof process !== 'undefined' && process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME && (
                    <CldUploadButton
                        uploadPreset={process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || 'unsigned_pfp_upload'}
                        className="bg-secondary hover:bg-secondary/80 text-secondary-foreground rounded-xl text-xs font-medium h-9 px-3 w-full flex items-center justify-center gap-2 border border-border cursor-pointer"
                        onSuccess={handlePfpUpload}
                    >
                      <UploadCloud className="w-3.5 h-3.5 text-blue-500" /> رفع عبر Cloudinary
                    </CldUploadButton>
                  )}
                </div>
              </div>
            </div>

            {/* Hero Banner Section */}
            <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-4">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-sm font-bold text-foreground flex items-center gap-2">
                  <span>صورة البانر العلوي للمنصة (اختياري)</span>
                </Label>
                {watchedHero && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => form.setValue('heroImageUrl', '', { shouldDirty: true, shouldValidate: true })}
                    className="h-8 px-2.5 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 ml-1" />
                    حذف البانر
                  </Button>
                )}
              </div>
              {watchedHero && (
                <img src={watchedHero} alt="Hero preview" className="rounded-xl mt-2 object-cover aspect-[3/1] w-full border border-border shadow-sm" />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs text-muted-foreground mb-1 flex items-center gap-1.5">
                    <span>رفع صورة بنر من الجهاز</span>
                    {isUploadingHero && <Loader2 className="w-3 h-3 animate-spin text-blue-500" />}
                  </Label>
                  <Input
                    type="file"
                    accept="image/*"
                    disabled={isUploadingHero}
                    onChange={handleHeroFileChange}
                    className="bg-background text-xs border-input h-9 rounded-xl text-foreground"
                  />
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground mb-1 block">أو رابط صورة مباشرة (URL)</Label>
                  <Input
                    type="text"
                    placeholder="https://... (اتركه فارغاً بدون بانر)"
                    {...form.register('heroImageUrl')}
                    className="bg-background text-xs border-input h-9 rounded-xl text-foreground"
                  />
                </div>
              </div>
              {typeof process !== 'undefined' && process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME && (
                <CldUploadButton
                    uploadPreset="unsigned_pfp_upload"
                    className="bg-secondary hover:bg-secondary/80 text-secondary-foreground rounded-xl text-xs font-medium h-9 px-3 w-full flex items-center justify-center gap-2 border border-border cursor-pointer"
                    onSuccess={handleHeroUpload}
                >
                    <UploadCloud className="w-3.5 h-3.5 text-blue-500" /> رفع البانر عبر Cloudinary
                </CldUploadButton>
              )}
            </div>
            
            {/* Subjects Selection & Custom Subject Creation */}
            <div className="space-y-3 p-4 rounded-2xl bg-muted/30 border border-border">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-bold text-foreground flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#3B82F6]" />
                    <span>المواد والمقررات التي تدرسها</span>
                  </Label>
                  <span className="text-[11px] text-muted-foreground">حدد المواد أو أضف مادة مخصصة</span>
                </div>

                {/* Add Custom Subject Bar */}
                <div className="flex gap-2">
                  <Input 
                    value={customSubjectInput}
                    onChange={(e) => setCustomSubjectInput(e.target.value)}
                    placeholder="أدخل اسم مادة مخصصة جديد (مثل: الفيزياء الطبية، التشريح، ...)"
                    className="h-10 text-xs bg-background border-input text-foreground rounded-xl"
                  />
                  <Button 
                    type="button" 
                    onClick={handleAddCustomSubject}
                    disabled={!customSubjectInput.trim()}
                    className="h-10 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs rounded-xl shrink-0 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة مادة مخصصة</span>
                  </Button>
                </div>

                <Controller
                    name="subjects"
                    control={form.control}
                    render={({ field }) => (
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 rounded-xl border border-border bg-background/60 p-3 max-h-60 overflow-y-auto">
                            {availableSubjects.map(subject => (
                                <div key={subject} className="flex items-center space-x-2 space-x-reverse bg-card p-2 rounded-lg border border-border/80">
                                    <Checkbox 
                                        id={`subject-${subject}`}
                                        checked={field.value?.includes(subject)}
                                        onCheckedChange={(checked) => {
                                            return checked
                                                ? field.onChange([...(field.value || []), subject])
                                                : field.onChange(field.value?.filter(s => s !== subject))
                                        }}
                                    />
                                    <Label htmlFor={`subject-${subject}`} className="text-xs text-foreground font-medium cursor-pointer truncate">{subject}</Label>
                                </div>
                            ))}
                        </div>
                    )}
                />
                {form.formState.errors.subjects && (
                    <p className="text-xs font-medium text-destructive">{form.formState.errors.subjects.message}</p>
                )}
            </div>

            {/* Grades Selection & Custom Grade Creation */}
            <div className="space-y-3 p-4 rounded-2xl bg-muted/30 border border-border">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-bold text-foreground flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-purple-500" />
                    <span>الصفوف والفرق الدراسية التي تدرس لها</span>
                  </Label>
                  <span className="text-[11px] text-muted-foreground">حدد المراحل أو أضف فرقة مخصصة</span>
                </div>

                {/* Add Custom Grade Bar */}
                <div className="flex gap-2">
                  <Input 
                    value={customGradeInput}
                    onChange={(e) => setCustomGradeInput(e.target.value)}
                    placeholder="أدخل اسم فرقة/صف مخصص جديد (مثل: الفرقة الخامسة، المستوى الثالث، ...)"
                    className="h-10 text-xs bg-background border-input text-foreground rounded-xl"
                  />
                  <Button 
                    type="button" 
                    onClick={handleAddCustomGrade}
                    disabled={!customGradeInput.trim()}
                    className="h-10 px-4 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-xl shrink-0 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة فرقة مخصصة</span>
                  </Button>
                </div>

                <Controller
                    name="gradesTaught"
                    control={form.control}
                    render={({ field }) => (
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 rounded-xl border border-border bg-background/60 p-3 max-h-60 overflow-y-auto">
                            {availableGrades.map(grade => (
                                <div key={grade} className="flex items-center space-x-2 space-x-reverse bg-card p-2 rounded-lg border border-border/80">
                                    <Checkbox 
                                        id={`grade-${grade}`}
                                        checked={field.value?.includes(grade)}
                                        onCheckedChange={(checked) => {
                                            return checked
                                                ? field.onChange([...(field.value || []), grade])
                                                : field.onChange(field.value?.filter(g => g !== grade))
                                        }}
                                    />
                                    <Label htmlFor={`grade-${grade}`} className="text-xs text-foreground font-medium cursor-pointer truncate">{grade}</Label>
                                </div>
                            ))}
                        </div>
                    )}
                />
                {form.formState.errors.gradesTaught && (
                    <p className="text-xs font-medium text-destructive">{form.formState.errors.gradesTaught.message}</p>
                )}
            </div>

            <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold h-12 rounded-xl text-sm shadow-lg shadow-blue-600/20 cursor-pointer" disabled={isSubmitting}>
              {isSubmitting ? 'جارٍ حفظ التغييرات...' : 'حفظ التغييرات في الملف الأكاديمي'}
            </Button>
          </form>
        </FormProvider>
      </CardContent>
    </Card>
  );
}
