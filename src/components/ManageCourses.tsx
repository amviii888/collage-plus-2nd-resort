'use client';

import '@/lib/zod-compat';
import { safeZodResolver } from '@/lib/zod-compat';
import { useState, useMemo, useEffect, useRef } from 'react';
import { useForm, Controller, useFieldArray, FormProvider } from 'react-hook-form';
import { z } from 'zod';
import Link from 'next/link';
import {
  addDoc,
  collection,
  doc,
  updateDoc,
  serverTimestamp,
  deleteDoc,
  deleteField,
  writeBatch,
  setDoc,
  query,
  where,
} from 'firebase/firestore';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { AppCache } from '@/lib/cache';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import type { Course, Teacher, Grade, Unit, Video, Test } from '@/lib/types';
import { grades as defaultCollegeGrades } from '@/lib/data';
import {
  PlusCircle,
  Edit,
  Trash2,
  Download,
  BookOpen,
  GripVertical,
  FileText,
  BarChart3,
  Upload,
  Image as ImageIcon,
  ShieldCheck,
  Video as VideoIcon,
  Sparkles,
  Layers,
  GraduationCap,
  Lock,
  ExternalLink,
  Plus,
  X,
  Check,
  CheckCircle,
  Film,
  Repeat,
  KeyRound,
} from 'lucide-react';
import { Skeleton } from './ui/skeleton';
import { Checkbox } from './ui/checkbox';
import { useTranslation } from 'react-i18next';
import Image from 'next/image';
import { Badge } from './ui/badge';
import { v4 as uuidv4 } from 'uuid';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { uploadImageToCloudinary, uploadFileToCloudinary, uploadMultiplePagesToCloudinary } from '@/lib/cloudinary';
import { isBunnyStreamUrl } from '@/lib/bunnyStream';
import { BunnyVideoUploader } from '@/components/BunnyVideoUploader';

function cleanFirestorePayload(obj: any): any {
  if (obj === undefined) return undefined;
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(item => cleanFirestorePayload(item)).filter(item => item !== undefined);
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      const sanitized = cleanFirestorePayload(value);
      if (sanitized !== undefined) {
        clean[key] = sanitized;
      }
    }
  }
  return clean;
}

const videoSchema = z.object({
  id: z.string(),
  title: z.string().min(1, 'Video title is required'),
  url: z.string().min(1, 'Video URL or Bunny Video ID is required'),
  enableQrStamp: z.boolean().optional().nullable(),
  enableAudioTts: z.boolean().optional().nullable(),
  enableVisualWatermark: z.boolean().optional().nullable(),
});

const unitSchema = z.object({
  id: z.string(),
  title: z.string().min(1, 'Unit title is required'),
  videos: z.array(videoSchema).min(1, 'Each unit must have at least one video/lesson.'),
  attachmentUrl: z.string().optional().nullable().or(z.literal('')),
  attachmentPages: z.array(z.string()).optional().nullable(),
  attachmentType: z.enum(['images', 'pdf', 'link']).optional().nullable().or(z.literal('')),
});

const courseSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  description: z.string().optional().default(''),
  units: z.array(unitSchema).min(1, 'Course must have at least one unit.'),
  thumbnailUrl: z.string().optional().default(''),
  attachmentUrl: z.string().optional().nullable().or(z.literal('')),
  attachmentPages: z.array(z.string()).optional().nullable(),
  attachmentType: z.enum(['images', 'pdf', 'link']).optional().nullable().or(z.literal('')),
  videoNote: z.string().max(1000, 'Note must be 1000 characters or less.').optional().nullable(),
  grades: z.array(z.string()).optional().default([]),
  subjects: z.array(z.string()).optional().default([]),
  locked: z.boolean().default(false),
  lockMode: z.enum(['requests_only', 'codes_only', 'both']).default('codes_only').optional().nullable(),
  price: z.coerce.number().min(0).optional().nullable().catch(0),
  viewLimit: z.coerce.number().int().min(1, 'الحد الأدنى للمشاهدات هو 1').max(3, 'الحد الأقصى للمشاهدات هو 3').catch(3),
  testId: z.string().optional().nullable(),
  enableQrStamp: z.boolean().optional().nullable(),
  enableAudioTts: z.boolean().optional().nullable(),
  enableVisualWatermark: z.boolean().optional().nullable(),
});

type CourseFormValues = z.infer<typeof courseSchema>;

function NestedVideoArray({ unitIndex, control, register, errors, watch, setValue }: any) {
  const { fields, append, remove } = useFieldArray({
    control,
    name: `units.${unitIndex}.videos`,
  });

  const [activeUploadIndex, setActiveUploadIndex] = useState<number | null>(null);

  const handleAddNewAndUpload = () => {
    const newId = uuidv4();
    append({ id: newId, title: '', url: '' });
    setActiveUploadIndex(fields.length);
  };

  return (
    <div className="space-y-3.5">
      {fields.map((item, videoIndex) => {
        const videoUrlVal = watch(`units.${unitIndex}.videos.${videoIndex}.url`);
        const videoTitleVal = watch(`units.${unitIndex}.videos.${videoIndex}.title`);
        const isBunny = isBunnyStreamUrl(videoUrlVal || '');
        const isUploaderOpen = activeUploadIndex === videoIndex;

        return (
          <div
            key={item.id}
            className="flex flex-col gap-2.5 p-3.5 rounded-2xl bg-zinc-900/80 border border-zinc-800/80 transition-all hover:border-zinc-700"
          >
            <div className="flex flex-col md:flex-row items-start md:items-center gap-3 w-full">
              <div className="flex items-center gap-2 text-zinc-400 font-mono text-xs shrink-0">
                <Film className="w-4 h-4 text-emerald-400" />
                <span>#{videoIndex + 1}</span>
              </div>

              <div className="flex-grow grid grid-cols-1 md:grid-cols-2 gap-2.5 w-full">
                <div>
                  <Input
                    {...register(`units.${unitIndex}.videos.${videoIndex}.title`)}
                    placeholder={`عنوان المحاضرة / الدرس ${videoIndex + 1}`}
                    className="bg-white dark:bg-zinc-950/60 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-sm h-9"
                  />
                  {errors.units?.[unitIndex]?.videos?.[videoIndex]?.title && (
                    <p className="text-rose-500 text-xs mt-1">
                      {errors.units[unitIndex]!.videos![videoIndex]!.title!.message}
                    </p>
                  )}
                </div>

                <div>
                  <div className="relative flex items-center gap-1.5">
                    <div className="relative flex-1">
                      {isBunny ? (
                        <div className="flex items-center justify-between h-9 px-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs">
                          <div className="flex items-center gap-2 text-emerald-400 font-medium">
                            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span>فيديو سحابي مشفر (DRM Protected)</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setValue?.(`units.${unitIndex}.videos.${videoIndex}.url`, '', { shouldDirty: true, shouldTouch: true, shouldValidate: true })}
                            className="text-[11px] text-zinc-400 hover:text-rose-400 hover:underline px-1 py-0.5"
                            title="إزالة أو تغيير رابط الفيديو"
                          >
                            تغيير
                          </button>
                          <input type="hidden" {...register(`units.${unitIndex}.videos.${videoIndex}.url`)} />
                        </div>
                      ) : (
                        <div className="relative">
                          <Input
                            {...register(`units.${unitIndex}.videos.${videoIndex}.url`)}
                            placeholder="رابط يوتيوب أو فيديو خارجي"
                            className="bg-white dark:bg-zinc-950/60 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-sm h-9 pr-20"
                          />
                          {videoUrlVal && (
                            <span className="absolute right-2 top-1/2 -translate-y-1/2">
                              <Badge variant="outline" className="text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700 text-[10px] py-0 px-1.5">
                                External
                              </Badge>
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setActiveUploadIndex(isUploaderOpen ? null : videoIndex)}
                      className={`h-9 px-3 rounded-xl font-bold text-xs shrink-0 flex items-center gap-1.5 transition-all shadow-sm ${
                        isUploaderOpen
                          ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/40'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">
                        {isUploaderOpen ? 'إغلاق الرفع' : 'رفع من الهاتف'}
                      </span>
                    </Button>
                  </div>
                  {errors.units?.[unitIndex]?.videos?.[videoIndex]?.url && (
                    <p className="text-rose-500 text-xs mt-1">
                      {errors.units[unitIndex]!.videos![videoIndex]!.url!.message}
                    </p>
                  )}
                </div>
              </div>

              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-9 w-9 text-slate-400 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 shrink-0 self-end md:self-center"
                onClick={() => {
                  if (activeUploadIndex === videoIndex) setActiveUploadIndex(null);
                  remove(videoIndex);
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>

            {/* Embedded Bunny Video Uploader if activated for this row */}
            {isUploaderOpen && (
              <div className="mt-2 pt-2 border-t border-zinc-800/80">
                <BunnyVideoUploader
                  initialTitle={videoTitleVal || ''}
                  onUploadSuccess={(result) => {
                    // 1. Auto fill title if empty
                    if (!videoTitleVal || videoTitleVal.trim() === '') {
                      setValue?.(`units.${unitIndex}.videos.${videoIndex}.title`, result.title, { shouldDirty: true, shouldTouch: true, shouldValidate: false });
                    }
                    // 2. Auto fill URL with Bunny ID format
                    setValue?.(`units.${unitIndex}.videos.${videoIndex}.url`, `bunny:${result.videoId}`, { shouldDirty: true, shouldTouch: true, shouldValidate: false });
                    // Keep uploader open to see finished state / preview, user can close when ready
                  }}
                  onCancel={() => setActiveUploadIndex(null)}
                />
              </div>
            )}


          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-950/40 flex items-center gap-1.5"
          onClick={handleAddNewAndUpload}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>⚡ رفع درس فيديو جديد من الهاتف (Direct Phone Upload)</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="border-dashed border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900/30 hover:bg-slate-50 dark:hover:bg-zinc-900 text-xs text-slate-700 dark:text-zinc-300"
          onClick={() => append({ id: uuidv4(), title: '', url: '' })}
        >
          <PlusCircle className="mr-1.5 h-3.5 w-3.5 text-zinc-400" />
          <span>إضافة خانة درس يدوياً</span>
        </Button>
      </div>

      {errors.units?.[unitIndex]?.videos && typeof errors.units[unitIndex].videos !== 'string' && (
        <p className="text-rose-500 text-xs">{errors.units[unitIndex].videos?.message}</p>
      )}
    </div>
  );
}

function UnitMaterialsUploader({
  unitIndex,
  watch,
  setValue,
}: {
  unitIndex: number;
  watch: any;
  setValue: any;
}) {
  const { toast } = useToast();
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);

  const unitAttachmentPages: string[] = watch(`units.${unitIndex}.attachmentPages`) || [];
  const unitAttachmentUrl: string = watch(`units.${unitIndex}.attachmentUrl`) || '';

  const handleUploadUnitImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploading(true);
    setUploadProgress(0);
    try {
      const fileList = Array.from(files);
      const newUrls = await uploadMultiplePagesToCloudinary(
        fileList,
        `courses/units/unit_${unitIndex}_materials`,
        (_completed, _total, pct) => {
          setUploadProgress(pct);
        }
      );
      const updated = [...unitAttachmentPages, ...newUrls];
      setValue(`units.${unitIndex}.attachmentPages`, updated, { shouldDirty: true });
      if (!unitAttachmentUrl && newUrls[0]) {
        setValue(`units.${unitIndex}.attachmentUrl`, newUrls[0], { shouldDirty: true });
      }
      setValue(`units.${unitIndex}.attachmentType`, 'images', { shouldDirty: true });
      toast({
        title: '✅ تم رفع سلايدات الوحدة بنجاح',
        description: `تم إضافة ${newUrls.length} صفحة/سلايد مشفرة داخل الوحدة.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'فشل رفع الصور',
        description: err?.message || 'حدث خطأ أثناء رفع الصور.',
      });
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleUploadUnitPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setUploadProgress(0);
    try {
      const url = await uploadFileToCloudinary(
        file,
        `courses/units/unit_${unitIndex}_pdf`,
        (p) => setUploadProgress(p)
      );
      setValue(`units.${unitIndex}.attachmentUrl`, url, { shouldDirty: true });
      setValue(`units.${unitIndex}.attachmentType`, 'pdf', { shouldDirty: true });
      toast({
        title: '✅ تم رفع ملف PDF للوحدة بنجاح',
        description: 'تم تأمين وتشفير الملف داخل قارئ التطبيق المحمي.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'فشل الرفع',
        description: err?.message || 'تعذر رفع الملف.',
      });
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  const removePage = (pageIdx: number) => {
    const updated = unitAttachmentPages.filter((_, idx) => idx !== pageIdx);
    setValue(`units.${unitIndex}.attachmentPages`, updated, { shouldDirty: true });
    if (updated.length === 0 && unitAttachmentUrl === unitAttachmentPages[pageIdx]) {
      setValue(`units.${unitIndex}.attachmentUrl`, '', { shouldDirty: true });
    }
  };

  const removePdf = () => {
    setValue(`units.${unitIndex}.attachmentUrl`, '', { shouldDirty: true });
    if (unitAttachmentPages.length === 0) {
      setValue(`units.${unitIndex}.attachmentType`, undefined, { shouldDirty: true });
    }
  };

  return (
    <div className="mt-3 p-3.5 rounded-2xl bg-zinc-950/40 dark:bg-zinc-950/60 border border-emerald-500/30 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-bold text-slate-900 dark:text-white">
            مذكرات وسلايدات هذه الوحدة المحمية (Unit DRM Materials)
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            مشفر داخل القارئ 🔒
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="file"
            ref={imageInputRef}
            multiple
            accept="image/*"
            className="hidden"
            onChange={handleUploadUnitImages}
          />
          <input
            type="file"
            ref={pdfInputRef}
            accept="application/pdf"
            className="hidden"
            onChange={handleUploadUnitPdf}
          />

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isUploading}
            onClick={() => imageInputRef.current?.click()}
            className="h-8 px-2.5 rounded-xl border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold text-[11px] gap-1 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-purple-500" />
            <span>{isUploading ? 'جاري الرفع...' : 'رفع صور / سلايدات للوحدة'}</span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isUploading}
            onClick={() => pdfInputRef.current?.click()}
            className="h-8 px-2.5 rounded-xl border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-bold text-[11px] gap-1 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-blue-500" />
            <span>رفع PDF للوحدة</span>
          </Button>
        </div>
      </div>

      {isUploading && (
        <div className="p-2 rounded-xl bg-emerald-950/30 border border-emerald-500/20 text-xs text-emerald-300 flex items-center justify-between">
          <span>جاري معالجة وتشفير ملفات الوحدة وسلايداتها...</span>
          <span className="font-mono">{uploadProgress}%</span>
        </div>
      )}

      {/* PDF Attached Banner */}
      {unitAttachmentUrl && (
        <div className="flex items-center justify-between p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs">
          <div className="flex items-center gap-2 text-blue-300 truncate">
            <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span className="truncate font-mono text-[11px]">{unitAttachmentUrl}</span>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={removePdf}
            className="h-6 w-6 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 shrink-0"
            title="حذف ملف الـ PDF"
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      )}

      {/* Uploaded Page Images Preview */}
      {unitAttachmentPages.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-zinc-300">
            <span>سلايدات الوحدة المرفوعة ({unitAttachmentPages.length} صفحة):</span>
            <button
              type="button"
              onClick={() => setValue(`units.${unitIndex}.attachmentPages`, [], { shouldDirty: true })}
              className="text-rose-500 hover:text-rose-600 text-[10px] underline cursor-pointer"
            >
              مسح الكل
            </button>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2 max-h-32 overflow-y-auto p-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            {unitAttachmentPages.map((url, pIdx) => (
              <div key={pIdx} className="relative group aspect-[3/4] rounded-lg overflow-hidden border border-slate-200 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={`Slide ${pIdx + 1}`} className="w-full h-full object-cover" />
                <span className="absolute bottom-0 inset-x-0 bg-black/70 text-white text-[9px] text-center font-mono">
                  #{pIdx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => removePage(pIdx)}
                  className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center text-[10px] opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CourseForm({
  onFinished,
  teacherId,
  courseToEdit,
  teacher,
  tests,
  existingCourses = [],
  draftBridgeRef,
  onRequestClose,
}: {
  onFinished: () => void;
  teacherId: string;
  courseToEdit?: Course;
  teacher: Teacher;
  tests: Test[];
  existingCourses?: Course[];
  draftBridgeRef?: React.MutableRefObject<{
    hasUnsavedChanges: () => boolean;
    saveDraft: () => void;
    discardDraft: () => void;
  } | null>;
  onRequestClose?: () => void;
}) {
  const firestore = useFirestore();
  const { toast } = useToast();
  const { t } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<'info' | 'audience' | 'content' | 'access' | 'security'>('info');
  const [restoredDraftAt, setRestoredDraftAt] = useState<string | null>(null);
  const draftStorageKey = `mol5saty_course_draft_${teacherId}_${courseToEdit?.id || 'new'}`;

  // Custom subjects and grades state - NO generic default suggestions, only recent ones made by teacher
  const [allSubjects, setAllSubjects] = useState<string[]>(() => {
    let recent: string[] = [];
    if (typeof window !== 'undefined') {
      try {
        recent = JSON.parse(localStorage.getItem('teacher_recent_subjects') || '[]');
      } catch (e) {}
    }
    const fromCourses = existingCourses?.flatMap((c: any) => c.subjects || []) || [];
    const fromEdit = courseToEdit?.subjects || [];
    const combined = Array.from(new Set([...recent, ...fromCourses, ...fromEdit]))
      .map(s => String(s || '').trim())
      .filter(Boolean);
    return combined;
  });
  const [newSubjectInput, setNewSubjectInput] = useState('');

  const [allGrades, setAllGrades] = useState<string[]>(() => {
    const combined = Array.from(new Set([...defaultCollegeGrades, ...(courseToEdit?.grades || [])]));
    return combined;
  });
  const [newGradeInput, setNewGradeInput] = useState('');

  // Thumbnail upload state
  const [isUploadingThumb, setIsUploadingThumb] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Protected Lecture Materials & Slides state
  const [attachmentPages, setAttachmentPages] = useState<string[]>(() => {
    return courseToEdit?.attachmentPages || [];
  });
  const [isUploadingMaterials, setIsUploadingMaterials] = useState(false);
  const [materialProgress, setMaterialProgress] = useState(0);
  const materialFileInputRef = useRef<HTMLInputElement>(null);
  const pdfFileInputRef = useRef<HTMLInputElement>(null);

  const defaultValues: CourseFormValues = courseToEdit
    ? {
        title: courseToEdit.title || '',
        description: courseToEdit.description || '',
        thumbnailUrl: courseToEdit.thumbnailUrl || '',
        attachmentUrl: courseToEdit.attachmentUrl || '',
        videoNote: courseToEdit.videoNote || '',
        subjects: courseToEdit.subjects || [],
        grades: courseToEdit.grades || [],
        locked: courseToEdit.locked || false,
        lockMode: courseToEdit.lockMode || 'both',
        price: courseToEdit.price ?? 0,
        viewLimit: Math.min(3, Math.max(1, Number(courseToEdit.viewLimit) || 3)),
        units:
          courseToEdit.units ||
          (courseToEdit.videos ? [{ id: uuidv4(), title: 'Unit 1', videos: courseToEdit.videos }] : []),
        testId: courseToEdit.testId || 'none',
        enableQrStamp: courseToEdit.enableQrStamp ?? true,
        enableAudioTts: courseToEdit.enableAudioTts ?? true,
        enableVisualWatermark: courseToEdit.enableVisualWatermark ?? true,
      }
    : {
        title: '',
        description: '',
        units: [
          {
            id: uuidv4(),
            title: 'Unit 1: Course Overview & Introduction',
            videos: [{ id: uuidv4(), title: 'Lesson 1: Introduction', url: '', enableQrStamp: true, enableAudioTts: true, enableVisualWatermark: true }],
          },
        ],
        thumbnailUrl: 'https://picsum.photos/seed/course-thumb/800/450',
        attachmentUrl: '',
        videoNote: '',
        grades: ['Year 1 (First Year)'],
        subjects: [],
        locked: false,
        lockMode: 'codes_only',
        price: 0,
        viewLimit: 3,
        testId: 'none',
        enableQrStamp: true,
        enableAudioTts: true,
        enableVisualWatermark: true,
      };

  const form = useForm<CourseFormValues>({
    resolver: safeZodResolver(courseSchema),
    defaultValues: defaultValues,
  });

  const { register, handleSubmit, formState: { errors, isDirty }, control, watch, setValue, reset, getValues } = form;

  // Hydrate form from courseToEdit OR saved draft (if one exists)
  useEffect(() => {
    let loadedDraft: any = null;
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(draftStorageKey);
        if (raw) {
          loadedDraft = JSON.parse(raw);
        }
      } catch {}
    }

    if (loadedDraft?.values) {
      reset(loadedDraft.values);
      if (Array.isArray(loadedDraft.values.subjects) && loadedDraft.values.subjects.length > 0) {
        setAllSubjects((prev) => Array.from(new Set([...prev, ...loadedDraft.values.subjects])));
      }
      if (Array.isArray(loadedDraft.values.grades) && loadedDraft.values.grades.length > 0) {
        setAllGrades((prev) => Array.from(new Set([...prev, ...loadedDraft.values.grades])));
      }
      setAttachmentPages(Array.isArray(loadedDraft.attachmentPages) ? loadedDraft.attachmentPages : []);
      setRestoredDraftAt(loadedDraft.savedAt || new Date().toISOString());
      return;
    }

    setRestoredDraftAt(null);
    if (courseToEdit) {
      const normalizedSubjects = Array.isArray(courseToEdit.subjects) && courseToEdit.subjects.length > 0
        ? courseToEdit.subjects
        : ((courseToEdit as any).subject ? [String((courseToEdit as any).subject)] : []);
      const normalizedGrades = Array.isArray(courseToEdit.grades) && courseToEdit.grades.length > 0
        ? courseToEdit.grades
        : ((courseToEdit as any).grade ? [String((courseToEdit as any).grade)] : []);
      const rawUnits = courseToEdit.units && courseToEdit.units.length > 0
        ? courseToEdit.units
        : (courseToEdit.videos && courseToEdit.videos.length > 0
          ? [{ id: uuidv4(), title: 'Unit 1', videos: courseToEdit.videos }]
          : (courseToEdit.videoUrl
            ? [{ id: uuidv4(), title: 'Unit 1', videos: [{ id: uuidv4(), title: courseToEdit.title || 'Lesson 1', url: courseToEdit.videoUrl }] }]
            : [{ id: uuidv4(), title: 'Unit 1', videos: [{ id: uuidv4(), title: courseToEdit.title || 'Lesson 1', url: '' }] }]));
      const normalizedUnits = rawUnits.map((u: any, uIdx: number) => ({
        id: u?.id || uuidv4(),
        title: u?.title || `Unit ${uIdx + 1}`,
        videos: (Array.isArray(u?.videos) ? u.videos : []).map((v: any, vIdx: number) => ({
          id: v?.id || uuidv4(),
          title: v?.title || `Lesson ${vIdx + 1}`,
          url: v?.url || '',
          enableQrStamp: v?.enableQrStamp ?? true,
          enableAudioTts: v?.enableAudioTts ?? true,
          enableVisualWatermark: v?.enableVisualWatermark ?? true,
        })),
        attachmentUrl: u?.attachmentUrl || '',
        attachmentPages: Array.isArray(u?.attachmentPages) ? u.attachmentPages : undefined,
        attachmentType: (['images', 'pdf', 'link'].includes(u?.attachmentType) ? u.attachmentType : undefined),
      }));

      reset({
        title: courseToEdit.title || '',
        description: courseToEdit.description || '',
        thumbnailUrl: courseToEdit.thumbnailUrl || '',
        attachmentUrl: courseToEdit.attachmentUrl || '',
        videoNote: courseToEdit.videoNote || '',
        subjects: normalizedSubjects,
        grades: normalizedGrades,
        locked: Boolean(courseToEdit.locked),
        lockMode: (['requests_only', 'codes_only', 'both'].includes(courseToEdit.lockMode || '') ? courseToEdit.lockMode : 'codes_only') as any,
        price: courseToEdit.price ?? 0,
        viewLimit: Math.min(3, Math.max(1, Number(courseToEdit.viewLimit) || 3)),
        units: normalizedUnits,
        testId: courseToEdit.testId || 'none',
        enableQrStamp: courseToEdit.enableQrStamp ?? true,
        enableAudioTts: courseToEdit.enableAudioTts ?? true,
        enableVisualWatermark: courseToEdit.enableVisualWatermark ?? true,
      });
      if (normalizedSubjects.length > 0) {
        setAllSubjects((prev) => Array.from(new Set([...prev, ...normalizedSubjects])));
      }
      if (normalizedGrades.length > 0) {
        setAllGrades((prev) => Array.from(new Set([...prev, ...normalizedGrades])));
      }
      setAttachmentPages(courseToEdit.attachmentPages || []);
    } else {
      setAttachmentPages([]);
    }
  }, [courseToEdit, draftStorageKey, reset]);

  const saveCurrentAsDraft = () => {
    if (typeof window === 'undefined') return;
    try {
      const currentValues = getValues();
      const payload = {
        values: currentValues,
        attachmentPages,
        savedAt: new Date().toISOString(),
        title: currentValues.title || (courseToEdit?.title || 'مسودة بدون عنوان'),
      };
      localStorage.setItem(draftStorageKey, JSON.stringify(payload));
      window.dispatchEvent(new Event('course_draft_updated'));
      toast({
        title: 'تم حفظ المسودة بنجاح',
        description: 'يمكنك متابعة إنشاء الكورس في أي وقت دون فقدان أي بيانات.',
      });
    } catch (e) {
      console.warn('Could not save course draft:', e);
    }
  };

  const discardCurrentDraft = () => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(draftStorageKey);
        window.dispatchEvent(new Event('course_draft_updated'));
      } catch {}
    }
    setRestoredDraftAt(null);
  };

  useEffect(() => {
    if (!draftBridgeRef) return;
    draftBridgeRef.current = {
      hasUnsavedChanges: () => {
        const v = getValues();
        const hasTypedNewContent = !courseToEdit && Boolean(
          (v.title && v.title.trim()) ||
          (v.description && v.description.trim()) ||
          (v.subjects && v.subjects.length > 0) ||
          (v.units && v.units.some((u: any) => u.videos?.some((vid: any) => vid.url && vid.url.trim()))) ||
          attachmentPages.length > 0
        );
        return isDirty || hasTypedNewContent || Boolean(restoredDraftAt);
      },
      saveDraft: saveCurrentAsDraft,
      discardDraft: discardCurrentDraft,
    };
    return () => {
      if (draftBridgeRef) draftBridgeRef.current = null;
    };
  });

  const handleUploadMaterialImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploadingMaterials(true);
    setMaterialProgress(0);
    try {
      const fileList = Array.from(files);
      const newUrls: string[] = [];
      for (let i = 0; i < fileList.length; i++) {
        const f = fileList[i];
        const url = await uploadFileToCloudinary(f, 'courses/materials', (p) => {
          const overall = Math.round(((i + (p / 100)) / fileList.length) * 100);
          setMaterialProgress(overall);
        });
        newUrls.push(url);
      }
      setAttachmentPages(prev => [...prev, ...newUrls]);
      if (!watch('attachmentUrl') && newUrls[0]) {
        setValue('attachmentUrl', newUrls[0]);
      }
      toast({
        title: 'تم رفع مذكرات المحاضرة بنجاح 🔒',
        description: `تم إضافة ${newUrls.length} صفحة/سلايد مشفرة داخل التطبيق.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'فشل رفع المذكرات',
        description: err?.message || 'تعذر رفع صور المذكرة إلى السحابة.',
      });
    } finally {
      setIsUploadingMaterials(false);
      setMaterialProgress(0);
      if (materialFileInputRef.current) {
        materialFileInputRef.current.value = '';
      }
    }
  };

  const handleUploadPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingMaterials(true);
    setMaterialProgress(0);
    try {
      const url = await uploadFileToCloudinary(file, 'courses/pdf_materials', (p) => {
        setMaterialProgress(p);
      });
      setValue('attachmentUrl', url, { shouldValidate: true });
      toast({
        title: 'تم رفع ملف المذكرة بنجاح 🔒',
        description: 'تم ربط ملف المذكرة المحمية بالمقرر.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'فشل الرفع',
        description: err?.message || 'تعذر رفع الملف.',
      });
    } finally {
      setIsUploadingMaterials(false);
      setMaterialProgress(0);
      if (pdfFileInputRef.current) {
        pdfFileInputRef.current.value = '';
      }
    }
  };

  const removeAttachmentPage = (idxToRemove: number) => {
    setAttachmentPages(prev => {
      const updated = prev.filter((_, idx) => idx !== idxToRemove);
      if (updated.length === 0 && watch('attachmentUrl')?.includes('/courses/materials/')) {
        setValue('attachmentUrl', '');
      } else if (updated.length > 0 && watch('attachmentUrl') === prev[idxToRemove]) {
        setValue('attachmentUrl', updated[0]);
      }
      return updated;
    });
  };

  const { fields: unitFields, append: appendUnit, remove: removeUnit } = useFieldArray({
    control,
    name: 'units',
  });

  const thumbnailUrlValue = watch('thumbnailUrl');
  const isLocked = watch('locked');

  const handleAddCustomSubject = () => {
    const trimmed = newSubjectInput.trim();
    if (!trimmed) return;
    if (!allSubjects.includes(trimmed)) {
      setAllSubjects((prev) => {
        const next = [...prev, trimmed];
        try {
          localStorage.setItem('teacher_recent_subjects', JSON.stringify(next));
        } catch (e) {}
        return next;
      });
    }
    const currentSelected = form.getValues('subjects') || [];
    if (!currentSelected.includes(trimmed)) {
      setValue('subjects', [...currentSelected, trimmed], { shouldValidate: true, shouldDirty: true });
    }
    setNewSubjectInput('');
  };

  const handleRemoveRecentSubject = (subjectToRemove: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setAllSubjects((prev) => {
      const next = prev.filter((s) => s !== subjectToRemove);
      try {
        localStorage.setItem('teacher_recent_subjects', JSON.stringify(next));
      } catch (err) {}
      return next;
    });
    const currentSelected = form.getValues('subjects') || [];
    if (currentSelected.includes(subjectToRemove)) {
      setValue('subjects', currentSelected.filter(s => s !== subjectToRemove), { shouldValidate: true, shouldDirty: true });
    }
  };

  const handleAddCustomGrade = () => {
    const trimmed = newGradeInput.trim();
    if (!trimmed) return;
    if (!allGrades.includes(trimmed)) {
      setAllGrades((prev) => [...prev, trimmed]);
    }
    const currentSelected = form.getValues('grades') || [];
    if (!currentSelected.includes(trimmed)) {
      setValue('grades', [...currentSelected, trimmed]);
    }
    setNewGradeInput('');
  };

  const handlePopulateTestCourse = () => {
    reset({
      title: 'مقرر المحاضرات الإكلينيكية المتقدمة (تجريبي)',
      description: 'كورس تجريبي متكامل لاختبار وحدات الفيديو، نظام القفل المزدوج (كود + طلبات)، وبنك الأسئلة التفاعلي.',
      thumbnailUrl: 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?q=80&w=1200',
      attachmentUrl: 'https://drive.google.com',
      videoNote: 'يرجى مراجعة ملخص الوحدة الأولى والحلول النموذجية قبل الاختبار.',
      grades: ['الفرقة الأولى (Year 1)', 'الفرقة الثانية (Year 2)'],
      subjects: ['الفيزياء الطبية الحيوية', 'العلوم السريرية'],
      locked: true,
      lockMode: 'codes_only',
      price: 250,
      viewLimit: 3,
      testId: 'none',
      units: [
        {
          id: uuidv4(),
          title: 'الوحدة الأولى: الأساسيات والمفاهيم الكبرى',
          videos: [
            { id: uuidv4(), title: 'المحاضرة 1: مقدمة وشرح عملي', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
            { id: uuidv4(), title: 'المحاضرة 2: تطبيق إكلينيكي', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }
          ]
        },
        {
          id: uuidv4(),
          title: 'الوحدة الثانية: التحليل المتقدم وبنك الأسئلة',
          videos: [
            { id: uuidv4(), title: 'المحاضرة 3: حل النماذج الشاملة', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }
          ]
        }
      ]
    });
    toast({
      title: '🧪 تم تعبئة الكورس التجريبي!',
      description: 'تم تجهيز الوحدات والفيديوهات وتفعيل نظام القفل المزدوج للتجربة السريعة.',
    });
  };

  const handleThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingThumb(true);
    setUploadProgress(10);

    try {
      const uploadedUrl = await uploadImageToCloudinary(file, (percent) => {
        setUploadProgress(percent);
      });

      setValue('thumbnailUrl', uploadedUrl, { shouldValidate: true });
      toast({
        title: 'Thumbnail Uploaded',
        description: 'Course thumbnail has been set.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err.message || 'Could not upload thumbnail.',
      });
    } finally {
      setIsUploadingThumb(false);
    }
  };

  const onSubmit = async (data: CourseFormValues) => {
    if (!firestore) return;
    setIsSubmitting(true);
    try {
      const rawCourseData: Record<string, any> = {
        title: data.title || '',
        description: data.description || '',
        thumbnailUrl: data.thumbnailUrl || '',
        attachmentUrl: data.attachmentUrl || (attachmentPages[0] || ''),
        attachmentPages: attachmentPages || [],
        attachmentType: (attachmentPages && attachmentPages.length > 0) ? 'images' : (data.attachmentUrl ? 'pdf' : undefined),
        videoNote: data.videoNote || '',
        grades: Array.isArray(data.grades) ? data.grades : [],
        subjects: Array.isArray(data.subjects) ? data.subjects : [],
        locked: Boolean(data.locked),
        lockMode: data.lockMode || 'codes_only',
        price: Number(data.price ?? 0),
        viewLimit: Math.min(3, Math.max(1, Math.round(Number(data.viewLimit) || 3))),
        enableQrStamp: data.enableQrStamp ?? true,
        enableAudioTts: data.enableAudioTts ?? true,
        enableVisualWatermark: data.enableVisualWatermark ?? true,
        units: (data.units || []).map((u) => ({
          id: u.id || uuidv4(),
          title: u.title || '',
          videos: (u.videos || []).map((v) => ({
            id: v.id || uuidv4(),
            title: v.title || '',
            url: v.url || '',
            enableQrStamp: v.enableQrStamp ?? true,
            enableAudioTts: v.enableAudioTts ?? true,
            enableVisualWatermark: v.enableVisualWatermark ?? true,
          })),
          attachmentUrl: u.attachmentUrl || undefined,
          attachmentPages: Array.isArray(u.attachmentPages) ? u.attachmentPages : undefined,
          attachmentType: u.attachmentType || undefined,
        })),
        teacherId,
        teacherName: teacher?.name || courseToEdit?.teacherName || '',
        teacherProfilePictureUrl: teacher?.profilePictureUrl ?? courseToEdit?.teacherProfilePictureUrl ?? null,
      };

      try {
        const curRecent: string[] = JSON.parse(localStorage.getItem('teacher_recent_subjects') || '[]');
        const updatedRecent = Array.from(new Set([...curRecent, ...(rawCourseData.subjects || [])])).filter(Boolean);
        localStorage.setItem('teacher_recent_subjects', JSON.stringify(updatedRecent));
      } catch (e) {}

      if (
        data.testId &&
        typeof data.testId === 'string' &&
        data.testId !== 'none' &&
        data.testId !== 'undefined' &&
        data.testId.trim() !== ''
      ) {
        rawCourseData.testId = data.testId.trim();
      }

      const courseData = cleanFirestorePayload(rawCourseData);

      // Save to local offline store first (One-Way Smart Push state-label pattern)
      const saveLocally = (courseId: string, isSynced: boolean) => {
        try {
          const localKey = `offline_teacher_courses_${teacherId}`;
          const existing: any[] = JSON.parse(localStorage.getItem(localKey) || '[]');
          const localCourse = {
            ...courseData,
            id: courseId,
            synced: isSynced,
            updatedAt: new Date().toISOString(),
            createdAt: courseToEdit?.createdAt || new Date().toISOString(),
          };
          const idx = existing.findIndex(c => c.id === courseId);
          if (idx >= 0) {
            existing[idx] = localCourse;
          } else {
            existing.unshift(localCourse);
          }
          localStorage.setItem(localKey, JSON.stringify(existing));
        } catch (e) {
          console.warn('Could not cache course locally:', e);
        }
      };

      try {
        if (courseToEdit) {
          const courseRef = doc(firestore, 'teachers', teacherId, 'courses', courseToEdit.id);

          const updatePayload: Record<string, any> = {
            ...courseData,
            updatedAt: serverTimestamp(),
          };

          if (!courseData.testId && courseToEdit.testId) {
            updatePayload.testId = deleteField();
          }

          await setDoc(courseRef, updatePayload, { merge: true });

          if (courseToEdit.isFeatured) {
            try {
              const featuredCourseRef = doc(firestore, 'featuredCourses', courseToEdit.id);
              const featuredPayload: Record<string, any> = {
                ...courseData,
                id: courseToEdit.id,
                isFeatured: true,
                teacherName: teacher?.name || courseToEdit.teacherName || '',
                teacherProfilePictureUrl: teacher?.profilePictureUrl ?? courseToEdit.teacherProfilePictureUrl ?? null,
                updatedAt: serverTimestamp(),
              };
              if (!courseData.testId && courseToEdit.testId) {
                featuredPayload.testId = deleteField();
              }
              await setDoc(featuredCourseRef, featuredPayload, { merge: true });
            } catch (featErr) {
              console.warn('Could not sync featuredCourses mirror:', featErr);
            }
          }

          saveLocally(courseToEdit.id, true);
          toast({ title: t('Course updated successfully') });
        } else {
          const courseCollection = collection(firestore, 'teachers', teacherId, 'courses');
          const docRef = await addDoc(courseCollection, { ...courseData, createdAt: serverTimestamp() });
          saveLocally(docRef.id, true);
          toast({ title: t('Course added successfully') });
        }
      } catch (cloudErr: any) {
        console.warn('Firestore publish offline/connection error:', cloudErr);
        const isOfflineOrUnavailable = 
          cloudErr?.code === 'unavailable' || 
          cloudErr?.message?.includes('unavailable') ||
          cloudErr?.message?.includes('offline') ||
          cloudErr?.message?.includes('Could not reach Cloud Firestore') ||
          (typeof navigator !== 'undefined' && !navigator.onLine);

        if (isOfflineOrUnavailable) {
          const fallbackId = courseToEdit?.id || ('local_' + Date.now());
          saveLocally(fallbackId, false);
          toast({
            title: 'تم حفظ الكورس محلياً بنجاح (Offline Mode) 💾',
            description: 'الشبكة غير متوفرة حالياً، تم تأمين حفظ الكورس على جهازك وسيتم رفعه للسحابة عند استقرار الاتصال.',
          });
        } else {
          throw cloudErr;
        }
      }

      // Evict cache
      AppCache.clear(`coll_teachers/${teacherId}/courses`);
      AppCache.clear(`doc_teachers/${teacherId}/courses`);
      AppCache.clear(`query_teachers/${teacherId}/courses`);
      AppCache.clear(`coll_featuredCourses`);
      AppCache.clear(`query_featuredCourses`);
      AppCache.clear(`doc_featuredCourses`);

      // Clear saved draft once published
      discardCurrentDraft();
      onFinished();
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('Error saving course'), description: error.message });
    }
    setIsSubmitting(false);
  };

  const onInvalid = (formErrors: any) => {
    const firstKey = Object.keys(formErrors || {})[0];
    if (firstKey === 'grades' || firstKey === 'subjects') {
      setActiveTab('audience');
    } else if (firstKey === 'units') {
      setActiveTab('content');
    } else if (firstKey === 'price' || firstKey === 'viewLimit' || firstKey === 'locked' || firstKey === 'lockMode') {
      setActiveTab('access');
    } else if (firstKey) {
      setActiveTab('info');
    }

    const extractMsg = (err: any): string | null => {
      if (!err) return null;
      if (typeof err.message === 'string' && err.message) return err.message;
      if (Array.isArray(err)) {
        for (const item of err) {
          const m = extractMsg(item);
          if (m) return m;
        }
      } else if (typeof err === 'object') {
        for (const v of Object.values(err)) {
          const m = extractMsg(v);
          if (m) return m;
        }
      }
      return null;
    };

    const msg = extractMsg(formErrors) || 'يرجى التحقق من جميع الحقول المطلوبة قبل الحفظ.';
    toast({
      variant: 'destructive',
      title: courseToEdit ? 'تعذر تحديث الكورس' : 'تعذر نشر الكورس',
      description: msg,
    });
  };

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={handleSubmit(onSubmit, onInvalid)} className="flex flex-col h-full space-y-6">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 p-1.5 bg-slate-100 dark:bg-zinc-900/90 border border-slate-200 dark:border-zinc-800/80 rounded-2xl overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('info')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
              activeTab === 'info'
                ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-black shadow-md shadow-emerald-500/20'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-zinc-800/60'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" /> نظرة عامة
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audience')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
              activeTab === 'audience'
                ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-black shadow-md shadow-emerald-500/20'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-zinc-800/60'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" /> الفرق والمواد
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('content')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
              activeTab === 'content'
                ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-black shadow-md shadow-emerald-500/20'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-zinc-800/60'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> الوحدات والدروس ({unitFields.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('access')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
              activeTab === 'access'
                ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-black shadow-md shadow-emerald-500/20'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-zinc-800/60'
            }`}
          >
            <Lock className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>القفل والأسعار</span>
            {isLocked && (
              <span className="text-[10px] bg-amber-400 text-black font-bold px-1.5 py-0.2 rounded-md">
                مغلق
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('security')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
              activeTab === 'security'
                ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-black shadow-md shadow-emerald-500/20'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-zinc-800/60'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>طبقات الحماية والأمان</span>
          </button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePopulateTestCourse}
            className="ml-auto text-xs font-bold border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 rounded-xl gap-1 shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>Populate Test Course</span>
          </Button>
        </div>

        {/* Tab 1: Course Overview */}
        <div className={activeTab === 'info' ? "space-y-5 animate-in fade-in duration-200" : "hidden"}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-4">
                <div>
                  <Label htmlFor="title" className="text-slate-800 dark:text-zinc-200 text-sm font-semibold">
                    عنوان المقرر (Course Title) <span className="text-emerald-500 dark:text-emerald-400">*</span>
                  </Label>
                  <Input
                    id="title"
                    {...register('title')}
                    placeholder="مثال: نظم التشغيل المتقدمة وهندسة النظم الموزعة"
                    className="bg-white dark:bg-zinc-900 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white mt-1.5 focus-visible:ring-emerald-500"
                  />
                  {errors.title && <p className="text-rose-500 text-xs mt-1">{errors.title.message}</p>}
                </div>

                <div>
                  <Label htmlFor="description" className="text-slate-800 dark:text-zinc-200 text-sm font-semibold">
                    وصف المقرر التفصيلي (Course Description) <span className="text-emerald-500 dark:text-emerald-400">*</span>
                  </Label>
                  <Textarea
                    id="description"
                    {...register('description')}
                    rows={4}
                    placeholder="اكتب وصفاً شاملاً للمواضيع والأهداف والمتطلبات الخاصة بالمقرر..."
                    className="bg-white dark:bg-zinc-900 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white mt-1.5 resize-none focus-visible:ring-emerald-500"
                  />
                  {errors.description && (
                    <p className="text-rose-500 text-xs mt-1">{errors.description.message}</p>
                  )}
                </div>

                <div>
                  <Label htmlFor="videoNote" className="text-slate-800 dark:text-zinc-200 text-sm font-semibold">
                    ملاحظات وتوجيهات الأستاذ للطلاب (اختياري)
                  </Label>
                  <Textarea
                    id="videoNote"
                    {...register('videoNote')}
                    rows={3}
                    placeholder="مثال: يرجى حل التمرين 4.2 قبل حضور محاضرة الخميس القادم."
                    className="bg-white dark:bg-zinc-900 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white mt-1.5 resize-none focus-visible:ring-emerald-500"
                  />
                  {errors.videoNote && (
                    <p className="text-rose-500 text-xs mt-1">{errors.videoNote.message}</p>
                  )}
                </div>
              </div>

              {/* Thumbnail & Attachments */}
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-slate-800 dark:text-zinc-200 text-sm font-semibold flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                      صورة غلاف المقرر (Thumbnail)
                    </Label>
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400">نسبة 16:9</span>
                  </div>

                  <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950 flex items-center justify-center group">
                    {thumbnailUrlValue ? (
                      <Image
                        src={thumbnailUrlValue}
                        alt="Thumbnail preview"
                        fill
                        className="object-cover transition-transform group-hover:scale-105"
                      />
                    ) : (
                      <div className="text-center text-slate-400 dark:text-zinc-500 p-4">
                        <ImageIcon className="w-8 h-8 mx-auto mb-2 opacity-50" />
                        <p className="text-xs">لم يتم اختيار صورة الغلاف بعد</p>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleThumbnailUpload}
                      accept="image/*"
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingThumb}
                      className="flex-1 border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
                    >
                      <Upload className="w-3.5 h-3.5 mr-2 text-emerald-500 dark:text-emerald-400" />
                      {isUploadingThumb ? `Uploading (${uploadProgress}%)` : 'Upload Image (Cloudinary)'}
                    </Button>
                  </div>

                  {thumbnailUrlValue ? (
                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">تم تعيين صورة غلاف الكورس بنجاح</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setValue('thumbnailUrl', '')}
                        className="text-xs text-rose-500 hover:text-rose-600 font-bold hover:underline"
                      >
                        إزالة الصورة
                      </button>
                    </div>
                  ) : (
                    <div>
                      <Label htmlFor="thumbnailUrl" className="text-xs text-slate-600 dark:text-zinc-400">
                        رابط صورة مخصصة (اختياري):
                      </Label>
                      <Input
                        id="thumbnailUrl"
                        type="text"
                        {...register('thumbnailUrl')}
                        placeholder="https://..."
                        className="bg-white dark:bg-zinc-950 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs mt-1 h-8"
                      />
                      {errors.thumbnailUrl && (
                        <p className="text-rose-500 text-xs mt-1">{errors.thumbnailUrl.message}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Protected Lecture Materials & In-App Viewer Studio */}
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 dark:border-zinc-800/80 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-emerald-500" />
                        <Label className="text-slate-900 dark:text-white text-xs font-bold">
                          مذكرات وسلايدات المحاضرة المحمية (Protected Lecture Materials)
                        </Label>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                          DRM مشفر
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        🔒 تعرض المذكرات حصرياً داخل مشغل التطبيق فقط مع علامة مائية مائلة مشفرة باسم ورقم وهاتف الطالب، مع حظر التحميل وتصوير الشاشة نهائياً.
                      </p>
                    </div>
                  </div>

                  {/* Hidden File Inputs for Cloudinary Direct Upload */}
                  <input
                    type="file"
                    ref={materialFileInputRef}
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUploadMaterialImages}
                    className="hidden"
                  />
                  <input
                    type="file"
                    ref={pdfFileInputRef}
                    accept="application/pdf"
                    onChange={handleUploadPdf}
                    className="hidden"
                  />

                  {/* Upload Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isUploadingMaterials}
                      onClick={() => materialFileInputRef.current?.click()}
                      className="h-9 px-3 rounded-xl border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Upload className="w-3.5 h-3.5 text-emerald-500" />
                      <span>{isUploadingMaterials ? 'جاري الرفع للسحابة...' : 'رفع صور / سلايدات المحاضرة (Images)'}</span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isUploadingMaterials}
                      onClick={() => pdfFileInputRef.current?.click()}
                      className="h-9 px-3 rounded-xl border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-bold text-xs gap-1.5 cursor-pointer shadow-xs"
                    >
                      <FileText className="w-3.5 h-3.5 text-blue-500" />
                      <span>رفع ملف PDF للمحاضرة</span>
                    </Button>

                    {attachmentPages.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setAttachmentPages([]);
                          setValue('attachmentUrl', '');
                        }}
                        className="h-9 px-2.5 rounded-xl text-rose-500 hover:bg-rose-500/10 font-bold text-xs gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>مسح كل الصفحات</span>
                      </Button>
                    )}
                  </div>

                  {/* Upload Progress Bar */}
                  {isUploadingMaterials && (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5 animate-in fade-in">
                      <div className="flex justify-between items-center text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        <span>جاري معالجة وتشفير ملفات المذكرة...</span>
                        <span>{materialProgress}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-emerald-950/30 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-200"
                          style={{ width: `${materialProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Uploaded Pages Preview Grid */}
                  {attachmentPages.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-zinc-300">
                        <span>صفحات وسلايدات المذكرة المحمية ({attachmentPages.length} صفحة):</span>
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                          محمية بالعلامة المائية المائلة
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 max-h-60 overflow-y-auto p-1 rounded-xl border border-slate-200 dark:border-zinc-800/80 bg-white dark:bg-zinc-950/50">
                        {attachmentPages.map((pageUrl, pIdx) => (
                          <div
                            key={pIdx}
                            className="relative group rounded-xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 aspect-[3/4] flex items-center justify-center shadow-xs"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={pageUrl}
                              alt={`Page ${pIdx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute top-1 right-1 bg-black/80 text-white text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md">
                              #{pIdx + 1}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeAttachmentPage(pIdx)}
                              className="absolute inset-0 bg-rose-600/80 text-white font-bold text-xs opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1 cursor-pointer"
                              title="حذف هذه الصفحة"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>حذف</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Direct Attachment URL Input */}
                  <div className="pt-2 border-t border-slate-200/60 dark:border-zinc-800/60 space-y-1.5">
                    <div className="flex justify-between items-center">
                      <Label htmlFor="attachmentUrl" className="text-slate-700 dark:text-zinc-300 text-xs font-semibold">
                        رابط المذكرة أو المستند المباشر (Direct Attachment URL):
                      </Label>
                      {watch('attachmentUrl') && (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                          <Check className="w-3 h-3" /> تم ربط المذكرة
                        </span>
                      )}
                    </div>
                    <Input
                      id="attachmentUrl"
                      {...register('attachmentUrl')}
                      placeholder="https://res.cloudinary.com/... or https://.../lecture.pdf"
                      className="bg-white dark:bg-zinc-950 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white text-xs h-9 font-mono"
                    />
                    {errors.attachmentUrl && (
                      <p className="text-rose-500 text-xs mt-1">{errors.attachmentUrl.message}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Tab 2: College Years & Subjects */}
        <div className={activeTab === 'audience' ? "space-y-6 animate-in fade-in duration-200" : "hidden"}>
            {/* College Academic Years */}
            <div className="p-5 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                    Applicable College Academic Years & Levels <span className="text-emerald-500 dark:text-emerald-400">*</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Select target university stages or add custom department years.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    value={newGradeInput}
                    onChange={(e) => setNewGradeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomGrade();
                      }
                    }}
                    placeholder="Add custom year / degree..."
                    className="h-8 text-xs bg-white dark:bg-zinc-950 border-slate-300 dark:border-zinc-700 w-48 text-slate-900 dark:text-white"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleAddCustomGrade}
                    className="h-8 px-3 bg-emerald-500 hover:bg-emerald-600 text-black text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" /> Add
                  </Button>
                </div>
              </div>

              <Controller
                name="grades"
                control={control}
                render={({ field }) => (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-56 overflow-y-auto pr-1">
                    {allGrades.map((grade) => {
                      const isChecked = field.value?.includes(grade);
                      return (
                        <div
                          key={grade}
                          onClick={() => {
                            if (isChecked) {
                              field.onChange(field.value?.filter((g) => g !== grade));
                            } else {
                              field.onChange([...(field.value || []), grade]);
                            }
                          }}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                            isChecked
                              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300 font-semibold'
                              : 'bg-white dark:bg-zinc-950/60 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-900 dark:hover:text-zinc-200'
                          }`}
                        >
                          <div className={`h-4 w-4 shrink-0 rounded border flex items-center justify-center transition-colors ${
                            isChecked ? 'bg-emerald-500 border-emerald-500 text-white dark:text-black' : 'border-slate-300 dark:border-zinc-600 bg-slate-50 dark:bg-zinc-900'
                          }`}>
                            {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                          </div>
                          <span className="truncate">{grade}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              />
              {errors.grades && <p className="text-rose-500 text-xs">{errors.grades.message}</p>}
            </div>

            {/* Applicable Subjects */}
            <div className="p-5 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                    المواد والأقسام (Subjects & Modules) <span className="text-emerald-500 dark:text-emerald-400">*</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    أضف مادتك الخاصة أو اختر من المواد التي قمت بإنشائها مسبقاً (بدون مواد عامة مقترحة).
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    value={newSubjectInput}
                    onChange={(e) => setNewSubjectInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomSubject();
                      }
                    }}
                    placeholder="اكتب اسم المادة (مثال: فيزياء حيوية)..."
                    className="h-9 text-xs bg-white dark:bg-zinc-950 border-slate-300 dark:border-zinc-700 w-56 text-slate-900 dark:text-white"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleAddCustomSubject}
                    className="h-9 px-3 bg-emerald-500 hover:bg-emerald-600 text-black text-xs font-bold"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" /> إضافة مادة
                  </Button>
                </div>
              </div>

              <Controller
                name="subjects"
                control={control}
                render={({ field }) => (
                  <div>
                    {allSubjects.length === 0 ? (
                      <div className="p-6 rounded-2xl border border-dashed border-slate-300 dark:border-zinc-800 text-center bg-white/50 dark:bg-zinc-950/40 space-y-1">
                        <BookOpen className="w-6 h-6 mx-auto text-slate-400 dark:text-zinc-500 opacity-60 mb-1" />
                        <p className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                          لا توجد مواد مقترحة مسبقاً.
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                          اكتب اسم مادتك في الخانة أعلاه واضغط (إضافة مادة) لإنشائها وتحديدها فوراً وحفظها للكورسات القادمة.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-600 dark:text-zinc-400">
                            المواد التي قمت بإنشائها مسبقاً ({allSubjects.length}):
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-56 overflow-y-auto pr-1">
                          {allSubjects.map((subject) => {
                            const isChecked = field.value?.includes(subject);
                            return (
                              <div
                                key={subject}
                                onClick={() => {
                                  if (isChecked) {
                                    field.onChange(field.value?.filter((s) => s !== subject));
                                  } else {
                                    field.onChange([...(field.value || []), subject]);
                                  }
                                }}
                                className={`group relative flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                                  isChecked
                                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300 font-semibold shadow-xs'
                                    : 'bg-white dark:bg-zinc-950/60 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-900 dark:hover:text-zinc-200'
                                }`}
                              >
                                <div className="flex items-center gap-2 truncate">
                                  <div className={`h-4 w-4 shrink-0 rounded border flex items-center justify-center transition-colors ${
                                    isChecked ? 'bg-emerald-500 border-emerald-500 text-white dark:text-black' : 'border-slate-300 dark:border-zinc-600 bg-slate-50 dark:bg-zinc-900'
                                  }`}>
                                    {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                                  </div>
                                  <span className="truncate">{subject}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => handleRemoveRecentSubject(subject, e)}
                                  className="opacity-0 group-hover:opacity-100 hover:text-rose-500 text-slate-400 p-0.5 rounded transition-opacity"
                                  title="حذف من المواد المقترحة مؤخراً"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              />
            </div>
          </div>

          {/* Tab 3: Units & Lectures */}
        <div className={activeTab === 'content' ? "space-y-4 animate-in fade-in duration-200" : "hidden"}>
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                  Course Curriculum Structure
                </h4>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Organize your course into units and attach lectures using Bunny Stream or YouTube.
                </p>
              </div>

              <Button
                type="button"
                size="sm"
                onClick={() =>
                  appendUnit({
                    id: uuidv4(),
                    title: `Unit ${unitFields.length + 1}: New Unit`,
                    videos: [{ id: uuidv4(), title: 'Lesson 1', url: '' }],
                  })
                }
                className="bg-emerald-500 hover:bg-emerald-600 text-black text-xs font-semibold"
              >
                <PlusCircle className="mr-1.5 h-4 w-4" /> Add New Unit
              </Button>
            </div>

            <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-2">
              {unitFields.map((unit, unitIndex) => (
                <Collapsible
                  key={unit.id}
                  className="p-4 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 transition-all"
                  defaultOpen
                >
                  <div className="flex items-center justify-between gap-3">
                    <CollapsibleTrigger asChild>
                      <div className="flex items-center gap-2 cursor-pointer flex-grow">
                        <GripVertical className="h-4 w-4 text-slate-400 dark:text-zinc-500" />
                        <Input
                          {...register(`units.${unitIndex}.title`)}
                          placeholder={`Unit ${unitIndex + 1} Title`}
                          className="text-sm font-bold border-0 p-0 h-auto bg-transparent text-slate-900 dark:text-white focus-visible:ring-0 focus-visible:ring-offset-0"
                        />
                      </div>
                    </CollapsibleTrigger>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-slate-400 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                      onClick={() => removeUnit(unitIndex)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  {errors.units?.[unitIndex]?.title && (
                    <p className="text-rose-500 text-xs mt-1 ml-6">
                      {errors.units[unitIndex]!.title!.message}
                    </p>
                  )}

                  <CollapsibleContent className="mt-4 pl-4 border-l-2 border-slate-200 dark:border-zinc-800 space-y-3">
                    <NestedVideoArray
                      unitIndex={unitIndex}
                      control={control}
                      register={register}
                      errors={errors}
                      watch={watch}
                      setValue={setValue}
                    />

                    <UnitMaterialsUploader
                      unitIndex={unitIndex}
                      watch={watch}
                      setValue={setValue}
                    />
                  </CollapsibleContent>
                </Collapsible>
              ))}
            </div>

            {errors.units && <p className="text-rose-500 text-xs">{errors.units.message}</p>}
            {unitFields.length === 0 && (
              <div className="text-center py-10 text-slate-500 dark:text-zinc-500 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl bg-slate-50/50 dark:bg-zinc-950/40">
                <Layers className="mx-auto h-8 w-8 mb-2 opacity-40" />
                <p className="text-sm">No units added yet. Click &quot;Add New Unit&quot; to begin.</p>
              </div>
            )}
          </div>

          {/* Tab 4: Access & Testing */}
          <div className={activeTab === 'access' ? "space-y-5 animate-in fade-in duration-200" : "hidden"}>
            {/* Lock Course Toggle */}
            <div className="p-5 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <Label htmlFor="locked" className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Lock className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                    Lock Course with Share Code & View Limit
                  </Label>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    When enabled, students must redeem a generated access code from the Teacher Codes tab to unlock this course.
                  </p>
                </div>
                <Controller
                  name="locked"
                  control={control}
                  render={({ field }) => (
                    <Switch id="locked" checked={field.value} onCheckedChange={field.onChange} />
                  )}
                />
              </div>

              {isLocked && (
                <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-4">
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-300 dark:border-emerald-500/30 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-400 font-bold">
                    <KeyRound className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>الكورس مغلق برمز وصول (Share Code Protected): يتم الشراء والتفعيل حصرياً بواسطة أكواد الوصول الصادرة من الأستاذ.</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <Label htmlFor="price" className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                        Full Course Price (EGP / جنيه مصري)
                      </Label>
                      <Input
                        id="price"
                        type="number"
                        min="0"
                        {...register('price')}
                        placeholder="e.g. 250"
                        className="bg-white dark:bg-zinc-950 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white h-9 text-xs"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Display price for full course unlock requests.
                      </p>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="viewLimit" className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                        الحد الأقصى لمرات فتح الكورس (1 إلى 3 مشاهدات)
                      </Label>
                      <Input
                        id="viewLimit"
                        type="number"
                        min="1"
                        max="3"
                        {...register('viewLimit')}
                        className="bg-white dark:bg-zinc-950 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white h-9 text-xs tabular-nums"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        مسموح للطالب بـ 1 إلى 3 مشاهدات كحد أقصى لكل تفعيل (الافتراضي: 3 مشاهدات).
                      </p>
                    </div>
                  </div>
                  {errors.viewLimit && (
                    <p className="text-rose-500 text-xs">{errors.viewLimit.message}</p>
                  )}
                </div>
              )}
            </div>

            {/* Link Test & Exam */}
            <div className="p-5 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-3">
              <div>
                <Label className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                  Link Assessment / Test (Optional)
                </Label>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Attach an online quiz or test that students must take alongside this course.
                </p>
              </div>

              <Controller
                name="testId"
                control={control}
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value || 'none'}>
                    <SelectTrigger className="bg-white dark:bg-zinc-950 border-slate-300 dark:border-zinc-800 text-slate-900 dark:text-white">
                      <SelectValue placeholder="Select a test to link" />
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white">
                      <SelectItem value="none">None (No Test Attached)</SelectItem>
                      {tests.filter((t) => Boolean(t && t.id)).map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.title || 'Untitled Assessment'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          {/* Tab 5: Security Layers */}
          <div className={activeTab === 'security' ? "space-y-5 animate-in fade-in duration-200" : "hidden"}>
            <div className="p-5 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-4">
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  طبقات حماية فيديو المقرر (Course Security Layers)
                </h4>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  يمكنك تفعيل أو إيقاف طبقات الحماية الثلاث لهذا المقرر (تطبق الإعدادات تلقائياً على جميع دروس وفيديوهات المقرر).
                </p>
              </div>

              <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-zinc-800">
                {/* Layer 1: QR Code Stamp */}
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>🛡️ الطبقة الأولى: ختم كود الـ QR الديناميكي</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      يظهر ختم QR متطابق مع بيانات الطالب الحالية في أعلى زاوية الفيديو.
                    </p>
                  </div>
                  <Controller
                    name="enableQrStamp"
                    control={control}
                    render={({ field }) => (
                      <Switch checked={field.value ?? true} onCheckedChange={field.onChange} />
                    )}
                  />
                </div>

                {/* Layer 2: Audio TTS Watermark */}
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>🔊 الطبقة الثانية: العلامة المائية الصوتية (TTS)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      تتلو اسم ورقم الطالب بصوت عالي الدقة بشكل فترات عشوائية أثناء تشغيل الفيديو لمنع تسجيل الصوت.
                    </p>
                  </div>
                  <Controller
                    name="enableAudioTts"
                    control={control}
                    render={({ field }) => (
                      <Switch checked={field.value ?? true} onCheckedChange={field.onChange} />
                    )}
                  />
                </div>

                {/* Layer 3: Visual Watermark & Diagonal Text */}
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>🎨 الطبقة الثالثة: العلامة المائية البصرية والخطوط المائلة</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      تعرض رقم الهاتف والبيانات بخطوط مائلة شفافة مستمرة وإطار ديناميكي يتحرك عبر الشاشة.
                    </p>
                  </div>
                  <Controller
                    name="enableVisualWatermark"
                    control={control}
                    render={({ field }) => (
                      <Switch checked={field.value ?? true} onCheckedChange={field.onChange} />
                    )}
                  />
                </div>
              </div>
            </div>
          </div>

        {/* Restored Draft Notice */}
        {restoredDraftAt && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 shrink-0" dir="rtl">
            <span>تم استعادة المسودة المحفوظة تلقائياً — يمكنك متابعة التعديل أو النشر الآن.</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                discardCurrentDraft();
                reset(defaultValues);
                setAttachmentPages(courseToEdit?.attachmentPages || []);
                toast({ title: 'تم مسح المسودة المحفوظة' });
              }}
              className="h-7 px-2.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
            >
              مسح المسودة
            </Button>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-zinc-800/80 mt-auto shrink-0">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            {isSubmitting ? 'Syncing...' : 'Changes will be immediately visible.'}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <Button
              type="button"
              variant="ghost"
              onClick={() => (onRequestClose ? onRequestClose() : onFinished())}
              className="text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => {
                saveCurrentAsDraft();
                onFinished();
              }}
              className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-bold"
            >
              حفظ كمسودة (Save Draft)
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="bg-emerald-500 hover:bg-emerald-600 text-black font-bold px-6 shadow-lg shadow-emerald-500/20"
            >
              {isSubmitting ? 'Saving Course...' : courseToEdit ? 'Update Course' : 'Publish Course'}
            </Button>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}

export function ManageCourses({ teacherId: initialTeacherId, teacher }: { teacherId: string; teacher: Teacher }) {
  const firestore = useFirestore();
  const { user } = useUser();
  const teacherId = useMemo(() => {
    if (initialTeacherId && initialTeacherId !== 'default_teacher' && initialTeacherId !== 'guest_teacher') return initialTeacherId;
    if (user && !user.isAnonymous) return user.uid;
    if (typeof window !== 'undefined') return localStorage.getItem('teacherId') || initialTeacherId;
    return initialTeacherId;
  }, [initialTeacherId, user]);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [courseToEdit, setCourseToEdit] = useState<Course | undefined>(undefined);
  const [deletingCourseId, setDeletingCourseId] = useState<string | null>(null);
  const [showLeaveDraftConfirm, setShowLeaveDraftConfirm] = useState(false);
  const [savedNewDraftTitle, setSavedNewDraftTitle] = useState<string | null>(null);
  const draftBridgeRef = useRef<{
    hasUnsavedChanges: () => boolean;
    saveDraft: () => void;
    discardDraft: () => void;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !teacherId) return;
    const syncDraftIndicator = () => {
      try {
        const raw = localStorage.getItem(`mol5saty_course_draft_${teacherId}_new`);
        if (raw) {
          const parsed = JSON.parse(raw);
          setSavedNewDraftTitle(parsed?.title || 'مسودة محفوظة');
        } else {
          setSavedNewDraftTitle(null);
        }
      } catch {
        setSavedNewDraftTitle(null);
      }
    };
    syncDraftIndicator();
    window.addEventListener('course_draft_updated', syncDraftIndicator);
    window.addEventListener('storage', syncDraftIndicator);
    return () => {
      window.removeEventListener('course_draft_updated', syncDraftIndicator);
      window.removeEventListener('storage', syncDraftIndicator);
    };
  }, [teacherId, isFormOpen]);

  // Auto-save draft silently if the browser tab is refreshed/closed mid-edit
  useEffect(() => {
    if (!isFormOpen || typeof window === 'undefined') return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (draftBridgeRef.current?.hasUnsavedChanges()) {
        draftBridgeRef.current.saveDraft();
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isFormOpen]);

  const handleFormDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (draftBridgeRef.current?.hasUnsavedChanges()) {
        setShowLeaveDraftConfirm(true);
        return;
      }
      setIsFormOpen(false);
    } else {
      setIsFormOpen(true);
    }
  };

  // Repost & Bump state
  const [repostingCourse, setRepostingCourse] = useState<Course | null>(null);
  const [isRepostModalOpen, setIsRepostModalOpen] = useState(false);
  const [repostTitle, setRepostTitle] = useState('');
  const [repostDescription, setRepostDescription] = useState('');
  const [repostPrice, setRepostPrice] = useState<number>(0);
  const [repostThumbnailUrl, setRepostThumbnailUrl] = useState('');
  const [selectedRepostUnitIds, setSelectedRepostUnitIds] = useState<string[]>([]);
  const [isReposting, setIsReposting] = useState(false);
  const [isUploadingRepostThumb, setIsUploadingRepostThumb] = useState(false);
  const repostThumbInputRef = useRef<HTMLInputElement>(null);

  const { toast } = useToast();
  const { t } = useTranslation();

  const handleOpenRepost = (course: Course) => {
    setRepostingCourse(course);
    setRepostTitle(course.title || '');
    setRepostDescription(course.description || '');
    setRepostPrice(course.price ?? 0);
    setRepostThumbnailUrl(course.thumbnailUrl || '');
    const unitIds = (course.units || []).map((u, idx) => u.id || `unit_${idx}`);
    setSelectedRepostUnitIds(unitIds);
    setIsRepostModalOpen(true);
  };

  const handleExecuteRepost = async () => {
    if (!repostingCourse || !firestore || !teacherId) return;
    setIsReposting(true);

    try {
      // Filter units according to teacher's selection
      const existingUnits = repostingCourse.units || [];
      const filteredUnits = existingUnits.filter((u, idx) => {
        const uId = u.id || `unit_${idx}`;
        return selectedRepostUnitIds.includes(uId);
      });

      // Generate a brand new document reference so the original course remains completely untouched
      const coursesCollection = collection(firestore, 'teachers', teacherId, 'courses');
      const newCourseDocRef = doc(coursesCollection);
      const newCourseId = newCourseDocRef.id;

      const rawNewCourseData: Record<string, any> = {
        title: repostTitle.trim() || repostingCourse.title,
        description: repostDescription.trim() || repostingCourse.description,
        price: Number(repostPrice ?? 0),
        thumbnailUrl: repostThumbnailUrl || repostingCourse.thumbnailUrl,
        units: filteredUnits.length > 0 ? filteredUnits : existingUnits,
        teacherId: teacherId,
        teacherName: repostingCourse.teacherName || '',
        teacherPhotoURL: repostingCourse.teacherPhotoURL || '',
        stage: repostingCourse.stage || '',
        grade: repostingCourse.grade || '',
        grades: Array.isArray(repostingCourse.grades) && repostingCourse.grades.length > 0
          ? repostingCourse.grades
          : (repostingCourse.grade ? [repostingCourse.grade] : []),
        term: repostingCourse.term || '',
        subjects: repostingCourse.subjects || [],
        tags: repostingCourse.tags || [],
        locked: Boolean(repostingCourse.locked),
        lockMode: repostingCourse.lockMode || 'codes_only',
        viewLimit: Math.min(3, Math.max(1, Number(repostingCourse.viewLimit) || 3)),
        isFree: repostingCourse.isFree ?? (Number(repostPrice ?? 0) === 0),
        isPublished: true,
        isFeatured: repostingCourse.isFeatured || false,
        testId: repostingCourse.testId || null,
        repostedFromCourseId: repostingCourse.id, // reference to source original
        repostedAt: serverTimestamp(),
        createdAt: serverTimestamp(), // Puts the reposted course at the very top of date-sorted feeds
        updatedAt: serverTimestamp(),
      };

      const newCoursePayload = cleanFirestorePayload(rawNewCourseData);

      // Save new course document to Firestore (leaving original course untouched)
      await setDoc(newCourseDocRef, newCoursePayload);

      // If featured, create a new featuredCourses document for the reposted course
      if (repostingCourse.isFeatured) {
        const featuredRef = doc(firestore, 'featuredCourses', newCourseId);
        await setDoc(featuredRef, {
          ...newCoursePayload,
          id: newCourseId,
        }).catch(() => {});
      }

      // Update offline local storage cache immediately:
      // The original course stays intact in existing, and the newly reposted course is prepended (unshifted) to the top!
      try {
        const localKey = `offline_teacher_courses_${teacherId}`;
        const existing: Course[] = JSON.parse(localStorage.getItem(localKey) || '[]');
        const newLocalCourse: Course = {
          ...repostingCourse,
          ...newCoursePayload,
          id: newCourseId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          repostedAt: new Date().toISOString(),
          synced: true,
        };
        // Prepend to the very top so it's the newest item
        existing.unshift(newLocalCourse);
        localStorage.setItem(localKey, JSON.stringify(existing));
        setOfflineCourses(existing);
      } catch (e) {}

      AppCache.clear(`coll_teachers/${teacherId}/courses`);
      AppCache.clear(`doc_teachers/${teacherId}/courses`);
      AppCache.clear(`query_teachers/${teacherId}/courses`);
      AppCache.clear(`coll_featuredCourses`);
      AppCache.clear(`query_featuredCourses`);

      setIsRepostModalOpen(false);
      setRepostingCourse(null);
      toast({
        title: t('Course Reposted Successfully!'),
        description: t('The course has been posted as a new item at the top. The original post remains unchanged.'),
      });
    } catch (e: any) {
      toast({ variant: 'destructive', title: t('Repost failed'), description: e.message });
    } finally {
      setIsReposting(false);
    }
  };

  const coursesQuery = useMemoFirebase(() => {
    if (!firestore || !teacherId) return null;
    return collection(firestore, 'teachers', teacherId, 'courses');
  }, [firestore, teacherId]);
  const { data: cloudCourses, isLoading } = useCollection<Course>(coursesQuery);

  const [offlineCourses, setOfflineCourses] = useState<Course[]>([]);

  useEffect(() => {
    if (typeof window !== 'undefined' && teacherId) {
      try {
        const localKey = `offline_teacher_courses_${teacherId}`;
        const stored = JSON.parse(localStorage.getItem(localKey) || '[]');
        setOfflineCourses(stored);
      } catch (e) {}
    }
  }, [teacherId, isFormOpen]);

  useEffect(() => {
    if (cloudCourses && cloudCourses.length > 0 && typeof window !== 'undefined' && teacherId) {
      try {
        const localKey = `offline_teacher_courses_${teacherId}`;
        localStorage.setItem(localKey, JSON.stringify(cloudCourses));
        setOfflineCourses(cloudCourses);
      } catch (e) {}
    }
  }, [cloudCourses, teacherId]);

  const courses = useMemo(() => {
    const list: Course[] = cloudCourses ? [...cloudCourses] : [];
    if (offlineCourses.length > 0) {
      offlineCourses.forEach(oc => {
        const idx = list.findIndex(c => c.id === oc.id);
        if (idx === -1) {
          list.push(oc);
        } else {
          list[idx] = { ...list[idx], ...oc };
        }
      });
    }
    return list;
  }, [cloudCourses, offlineCourses]);

  const testsQuery = useMemoFirebase(() => {
    if (!firestore || !teacherId) return null;
    return query(collection(firestore, 'tests'), where('teacherId', '==', teacherId));
  }, [firestore, teacherId]);
  const { data: tests, isLoading: testsLoading } = useCollection<Test>(testsQuery);

  const isLoadingData = isLoading || testsLoading;

  const handleEdit = (course: Course) => {
    setCourseToEdit(course);
    setIsFormOpen(true);
  };

  const handleDelete = async (course: Course) => {
    if (!firestore) return;
    const courseRef = doc(firestore, 'teachers', teacherId, 'courses', course.id);
    const featuredCourseRef = doc(firestore, 'featuredCourses', course.id);

    try {
      const batch = writeBatch(firestore);
      batch.delete(courseRef);
      if (course.isFeatured) {
        batch.delete(featuredCourseRef);
      }
      await batch.commit();

      // Also clean from offline cache if present
      try {
        const localKey = `offline_teacher_courses_${teacherId}`;
        const existing: any[] = JSON.parse(localStorage.getItem(localKey) || '[]');
        const filtered = existing.filter(c => c.id !== course.id);
        localStorage.setItem(localKey, JSON.stringify(filtered));
        setOfflineCourses(filtered);
      } catch (e) {}

      setDeletingCourseId(null);

      AppCache.clear(`coll_teachers/${teacherId}/courses`);
      AppCache.clear(`doc_teachers/${teacherId}/courses`);
      AppCache.clear(`query_teachers/${teacherId}/courses`);
      AppCache.clear(`coll_featuredCourses`);
      AppCache.clear(`query_featuredCourses`);
      AppCache.clear(`doc_featuredCourses`);

      toast({ title: t('Course deleted.') });
    } catch (e: any) {
      toast({ variant: 'destructive', title: t('Deletion failed'), description: e.message });
    }
  };

  const openNewCourseForm = () => {
    setCourseToEdit(undefined);
    setIsFormOpen(true);
  };

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-emerald-500 dark:text-emerald-400" /> My Academic Courses
          </h2>
          <p className="text-slate-500 dark:text-zinc-400 text-sm">
            Publish college lectures, units, DRM-secured videos, and assessments.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {savedNewDraftTitle && (
            <Button
              onClick={openNewCourseForm}
              variant="outline"
              size="sm"
              className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-bold"
            >
              <FileText className="mr-1.5 h-4 w-4 text-amber-500" />
              استكمال المسودة ({savedNewDraftTitle.slice(0, 18)})
            </Button>
          )}
          <Button asChild variant="outline" size="sm" className="border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800">
            <Link href="/teacher/courses/analytics">
              <BarChart3 className="mr-2 h-4 w-4 text-emerald-500 dark:text-emerald-400" /> Course Analytics
            </Link>
          </Button>
          <Button
            onClick={openNewCourseForm}
            size="sm"
            className="bg-emerald-500 hover:bg-emerald-600 text-black font-semibold shadow-lg shadow-emerald-500/20"
          >
            <PlusCircle className="mr-2 h-4 w-4" /> Add Course
          </Button>
        </div>
      </div>

      <div>
        {isLoadingData && courses.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[...Array(3)].map((_, i) => (
              <Skeleton key={i} className="h-64 w-full rounded-3xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {courses?.map((course) => (
              <Card
                key={course.id}
                className="flex flex-col rounded-3xl bg-white dark:bg-zinc-950/80 border border-slate-200 dark:border-zinc-800/80 overflow-hidden shadow-sm hover:shadow-md hover:border-emerald-500/50 dark:hover:border-zinc-700 transition-all"
              >
                <CardHeader className="p-0">
                  <div className="aspect-video w-full overflow-hidden relative bg-slate-100 dark:bg-zinc-900">
                    {course.thumbnailUrl ? (
                      <Image src={course.thumbnailUrl} alt={course.title} fill className="object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-slate-200 dark:bg-zinc-900 text-slate-400 dark:text-zinc-600">
                        <BookOpen className="w-10 h-10 opacity-40" />
                      </div>
                    )}
                    
                    {/* Top-Left: Price Badge */}
                    <div className="absolute top-3 left-3 z-10">
                      {course.price && course.price > 0 ? (
                        <Badge className="bg-emerald-500 hover:bg-emerald-600 text-black font-mono font-black text-xs shadow-lg shadow-black/30 px-2.5 py-0.5 border border-emerald-400">
                          {course.price} EGP
                        </Badge>
                      ) : (
                        <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-bold text-[11px] backdrop-blur-md px-2 py-0.5">
                          مجاني Free
                        </Badge>
                      )}
                    </div>

                    {/* Top-Right: Lock Status Badge */}
                    <div className="absolute top-3 right-3 z-10">
                      {course.locked ? (
                        <Badge className="bg-amber-500 hover:bg-amber-600 text-black font-bold text-[11px] flex items-center gap-1 shadow-lg shadow-black/30 px-2.5 py-0.5">
                          <Lock className="w-3 h-3" />
                          <span>مغلق بالأكواد (Share Code)</span>
                        </Badge>
                      ) : (
                        <Badge className="bg-emerald-500/30 text-emerald-800 dark:text-emerald-300 border border-emerald-400/40 font-bold text-[11px] backdrop-blur-md px-2 py-0.5">
                          مفتوح للجميع (Public)
                        </Badge>
                      )}
                    </div>

                    {course.isFeatured && (
                      <Badge className="absolute bottom-3 left-3 z-10 bg-blue-500 text-white font-bold text-[10px]">
                        Featured
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="flex-grow p-5 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5 mb-1">
                    {course.grades?.slice(0, 2).map((g) => (
                      <Badge key={g} variant="outline" className="text-[10px] text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-800">
                        {g}
                      </Badge>
                    ))}
                    {course.subjects?.slice(0, 2).map((s) => (
                      <Badge key={s} variant="outline" className="text-[10px] text-emerald-700 dark:text-emerald-400/80 border-emerald-500/30">
                        {s}
                      </Badge>
                    ))}
                  </div>

                  <h3 className="font-bold text-base text-slate-900 dark:text-white line-clamp-2">{course.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 line-clamp-2">{course.description}</p>

                  {/* Course Status Summary Strip */}
                  <div className="pt-2 border-t border-slate-100 dark:border-zinc-900 flex items-center justify-between text-[11px] text-slate-600 dark:text-zinc-400 font-mono">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                      {course.price && course.price > 0 ? `${course.price} EGP` : 'مجاني (0 EGP)'}
                    </span>
                    <span className="text-slate-300 dark:text-zinc-600">|</span>
                    <span className={course.locked ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400'}>
                      {course.locked ? 'مغلق بالأكواد' : 'متاح للجميع'}
                    </span>
                    <span className="text-slate-300 dark:text-zinc-600">|</span>
                    <span>{course.units?.length || 1} وحدات</span>
                  </div>
                </CardContent>
                <CardFooter className="flex items-center justify-between p-4 pt-0 border-t border-slate-100 dark:border-zinc-900">
                  <div className="flex items-center gap-2">
                    <Button asChild variant="ghost" size="sm" className="text-slate-600 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 text-xs px-2">
                      <Link href={`/teacher/courses/analytics?courseId=${course.id}`}>
                        <BarChart3 className="mr-1 h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" /> Analytics
                      </Link>
                    </Button>
                    <Button asChild variant="ghost" size="sm" className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 text-xs px-2">
                      <Link href={`/courses/${teacherId}/${course.id}`} target="_blank">
                        <ExternalLink className="mr-1 h-3.5 w-3.5" /> معاينة كطالب
                      </Link>
                    </Button>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenRepost(course)}
                      className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 text-xs px-2.5 font-bold flex items-center gap-1.5"
                    >
                      <Repeat className="h-3.5 w-3.5 text-emerald-500" />
                      <span>إعادة نشر (Repost)</span>
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleEdit(course)}
                      className="text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white text-xs px-2"
                    >
                      <Edit className="mr-1 h-3.5 w-3.5" /> Edit
                    </Button>
                    {deletingCourseId === course.id ? (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="destructive"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => handleDelete(course)}
                        >
                          {t('Confirm')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => setDeletingCourseId(null)}
                        >
                          {t('Cancel')}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 text-xs"
                        onClick={() => setDeletingCourseId(course.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </CardFooter>
              </Card>
            ))}

            {courses?.length === 0 && (
              <div className="col-span-full text-center py-20 text-slate-500 dark:text-zinc-500 space-y-4 border-2 border-dashed border-slate-200 dark:border-zinc-800 rounded-3xl bg-slate-50/50 dark:bg-zinc-950/40">
                <BookOpen className="mx-auto h-12 w-12 text-slate-400 dark:text-zinc-600" />
                <div>
                  <h3 className="text-base font-semibold text-slate-800 dark:text-zinc-300">No Courses Published Yet</h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-500 mt-1">
                    Click &quot;Add Course&quot; to launch your first university course.
                  </p>
                </div>
                <Button onClick={openNewCourseForm} className="bg-emerald-500 hover:bg-emerald-600 text-black font-semibold">
                  <PlusCircle className="mr-2 h-4 w-4" /> Create First Course
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full-Screen Pop-Out Modal Dialog */}
      <Dialog open={isFormOpen} onOpenChange={handleFormDialogOpenChange}>
        <DialogContent className="max-w-6xl w-[98vw] sm:w-[95vw] h-[96vh] sm:h-[90vh] max-h-[96vh] sm:max-h-[90vh] flex flex-col p-3.5 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl bg-white dark:bg-zinc-950/98 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white shadow-2xl overflow-hidden">
          <DialogHeader className="shrink-0 pb-4 border-b border-slate-200 dark:border-zinc-800/80">
            <DialogTitle className="text-xl md:text-2xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
              <Sparkles className="w-5 h-5 text-emerald-500 dark:text-emerald-400" />
              {courseToEdit ? 'Edit Course & Curriculum' : 'Add New Academic Course'}
            </DialogTitle>
            <DialogDescription className="text-slate-500 dark:text-zinc-400 text-xs">
              Configure course details, Bunny Stream video lectures, college stages, and access controls.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-grow overflow-y-auto pt-4 pr-1">
            <CourseForm
              onFinished={() => {
                setShowLeaveDraftConfirm(false);
                setIsFormOpen(false);
              }}
              onRequestClose={() => handleFormDialogOpenChange(false)}
              draftBridgeRef={draftBridgeRef}
              teacherId={teacherId}
              teacher={teacher}
              courseToEdit={courseToEdit}
              tests={tests || []}
              existingCourses={courses || []}
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Unsaved Course Leave Confirmation Popup (Continue Editing / Save as Draft / Discard) */}
      <Dialog open={showLeaveDraftConfirm} onOpenChange={setShowLeaveDraftConfirm}>
        <DialogContent className="max-w-md w-[94vw] rounded-3xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white p-6 shadow-2xl space-y-5" dir="rtl">
          <DialogHeader className="space-y-2 text-right">
            <DialogTitle className="text-lg font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
              <FileText className="w-5 h-5 text-amber-500 shrink-0" />
              <span>هل تريد الخروج من إنشاء الكورس؟</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
              لديك تقدم غير محفوظ في هذا الكورس. يمكنك حفظه كمسودة للعودة إليه لاحقاً، أو متابعة التعديل، أو تجاهله وحذف المسودة.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2.5">
            <Button
              type="button"
              onClick={() => setShowLeaveDraftConfirm(false)}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm cursor-pointer"
            >
              متابعة التعديل (Continue Editing)
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                draftBridgeRef.current?.saveDraft();
                setShowLeaveDraftConfirm(false);
                setIsFormOpen(false);
              }}
              className="w-full h-11 rounded-xl border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-bold text-sm cursor-pointer"
            >
              حفظ كمسودة والخروج (Save as Draft)
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                draftBridgeRef.current?.discardDraft();
                setShowLeaveDraftConfirm(false);
                setIsFormOpen(false);
              }}
              className="w-full h-10 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 font-bold text-sm cursor-pointer"
            >
              تجاهل وحذف (Discard)
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Repost & Bump Course Modal */}
      <Dialog open={isRepostModalOpen} onOpenChange={setIsRepostModalOpen}>
        <DialogContent className="max-w-md w-[95vw] rounded-3xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white p-6 shadow-2xl space-y-4">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-emerald-500 dark:text-emerald-400">
              <Repeat className="w-5 h-5" />
              إعادة نشر الكورس ورفعه للأعلى (Repost Course)
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400">
              سيتم نشر هذا المحتوى كمنشور جديد ومستقل في مقدمة القائمة والصفحة الرئيسية مباشرة، مع بقاء الكورس الأصلي كما هو دون أي تعديل أو استبدال.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">عنوان الكورس (Course Title)</Label>
              <Input
                value={repostTitle}
                onChange={(e) => setRepostTitle(e.target.value)}
                placeholder="عنوان الكورس..."
                className="bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">وصف الكورس (Description)</Label>
              <Textarea
                value={repostDescription}
                onChange={(e) => setRepostDescription(e.target.value)}
                placeholder="وصف الكورس أوالتحديثات الجديدة..."
                className="bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-white h-24"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">سعر الكورس الجديد (Price in EGP)</Label>
                <Input
                  type="number"
                  min="0"
                  value={repostPrice}
                  onChange={(e) => setRepostPrice(Number(e.target.value))}
                  placeholder="0"
                  className="bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-sm font-mono text-slate-900 dark:text-white"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">صورة الغلاف (Cover Photo)</Label>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    ref={repostThumbInputRef}
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setIsUploadingRepostThumb(true);
                      try {
                        const url = await uploadImageToCloudinary(file);
                        setRepostThumbnailUrl(url);
                      } catch (err) {}
                      setIsUploadingRepostThumb(false);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isUploadingRepostThumb}
                    onClick={() => repostThumbInputRef.current?.click()}
                    className="w-full h-10 rounded-xl text-xs font-bold border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200"
                  >
                    <Upload className="w-3.5 h-3.5 mr-1.5 text-emerald-500" />
                    <span>{isUploadingRepostThumb ? 'جاري الرفع...' : repostThumbnailUrl ? 'تغيير صورة الغلاف' : 'رفع صورة غلاف'}</span>
                  </Button>
                </div>
              </div>
            </div>

            {/* Units Selection Checklist (Include/Exclude units) */}
            <div className="space-y-2 p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-zinc-200">
                <div className="flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-emerald-500" />
                  <span>تحديد الوحدات المراد إعادة نشرها (Units to Include):</span>
                </div>
                <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                  {selectedRepostUnitIds.length} من أصل {(repostingCourse?.units || []).length}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                حدد الوحدات التي ترغب بإبقائها داخل الكورس واستبعاد غير المرغوب به:
              </p>

              <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                {(repostingCourse?.units || []).map((unit, idx) => {
                  const uId = unit.id || `unit_${idx}`;
                  const isChecked = selectedRepostUnitIds.includes(uId);
                  return (
                    <div
                      key={uId}
                      onClick={() => {
                        if (isChecked) {
                          if (selectedRepostUnitIds.length > 1) {
                            setSelectedRepostUnitIds(prev => prev.filter(id => id !== uId));
                          } else {
                            toast({ title: 'تنبيه', description: 'يجب اختيار وحدة واحدة على الأقل لإعادة النشر.' });
                          }
                        } else {
                          setSelectedRepostUnitIds(prev => [...prev, uId]);
                        }
                      }}
                      className={`flex items-center justify-between p-2 rounded-xl border text-xs cursor-pointer transition-all ${
                        isChecked
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-300 font-bold'
                          : 'bg-white dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-400'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Checkbox checked={isChecked} />
                        <span className="truncate max-w-[200px]">{unit.title || `الوحدة ${idx + 1}`}</span>
                      </div>
                      <span className="text-[10px] opacity-75 font-mono">
                        {(unit.videos || []).length} فيديوهات
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-800 dark:text-emerald-300 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>نفس الفيديوهات والروابط بدون إعادة رفع:</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-zinc-400 leading-relaxed">
                يحتوي الكورس على <span className="font-bold text-amber-500">{selectedRepostUnitIds.length} وحدات مختارة</span> وفيديوهات مرتبطة بنفس الخادم. إعادة النشر تضمن ظهور الكورس في أول قائمة الطلاب فوراً.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-900">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsRepostModalOpen(false)}
              className="text-xs text-slate-500"
            >
              إلغاء
            </Button>
            <Button
              size="sm"
              onClick={handleExecuteRepost}
              disabled={isReposting}
              className="bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-xs px-5 shadow-md shadow-emerald-500/20"
            >
              {isReposting ? 'جاري إعادة النشر...' : 'إعادة النشر فوراً للأعلى (Repost Now)'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
