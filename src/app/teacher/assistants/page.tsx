'use client';

import { useState } from 'react';
import { useUser, useDoc, useFirestore, useMemoFirebase, useCollection } from '@/firebase';
import { useLocalData } from '@/context/LocalDataContext';
import { doc, collection, query, where, deleteDoc } from 'firebase/firestore';
import type { Teacher } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Briefcase, Trash2, User, Clock, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/hooks/use-toast';

export default function TeacherAssistantsPage() {
    const { user, isUserLoading } = useUser();
    const { teacherId } = useLocalData();
    const firestore = useFirestore();
    const { t } = useTranslation();
    const { toast } = useToast();
    const [isRemoving, setIsRemoving] = useState<string | null>(null);
    const [refreshTrigger, setRefreshTrigger] = useState(0);

    const effectiveTeacherId = (user && !user.isAnonymous ? user.uid : null) || teacherId || (typeof window !== 'undefined' ? localStorage.getItem('teacherId') : null);

    const teacherRef = useMemoFirebase(() => {
        if (!firestore || !effectiveTeacherId) return null;
        return doc(firestore, 'teachers', effectiveTeacherId);
    }, [firestore, effectiveTeacherId]);
    
    const { data: cloudTeacher, isLoading: isTeacherLoading } = useDoc<Teacher>(teacherRef);

    const currentId = effectiveTeacherId || 'default_teacher';
    const teacher: Teacher = cloudTeacher || {
        id: currentId,
        name: user?.displayName || 'الأستاذ',
        email: user?.email || '',
        assistantCode: (effectiveTeacherId ? effectiveTeacherId.substring(0, 6).toUpperCase() : 'ASST01'),
        subjects: [],
        gradesTaught: [],
        approved: true,
        createdAt: new Date().toISOString() as any,
    };

    const assistantsRef = useMemoFirebase(() => {
        if (!firestore || !effectiveTeacherId) return null;
        return query(collection(firestore, 'assistants'), where('teacherId', '==', effectiveTeacherId));
    }, [firestore, effectiveTeacherId, refreshTrigger]);

    const { data: assistants, isLoading: isAssistantsLoading } = useCollection<any>(assistantsRef);

    const handleRemoveAssistant = async (assistantId: string, assistantName: string) => {
        if (!firestore) return;
        setIsRemoving(assistantId);
        try {
            await deleteDoc(doc(firestore, 'assistants', assistantId));
            toast({
                title: 'تم إزالة المساعد',
                description: `تم إزالة وصلاحيات ${assistantName} بنجاح.`,
            });
            setRefreshTrigger(prev => prev + 1);
        } catch (error: any) {
            toast({
                variant: 'destructive',
                title: 'خطأ',
                description: error.message || 'تعذر إزالة المساعد.',
            });
        } finally {
            setIsRemoving(null);
        }
    };

    if (isUserLoading && !effectiveTeacherId) {
        return (
            <div className="space-y-6 max-w-lg">
                <Skeleton className="h-64 w-full" />
                <Skeleton className="h-48 w-full" />
            </div>
        );
    }
    
    return (
        <div className="space-y-6 max-w-lg">
            <Card className="border-[#1E293B] bg-[#0F172A]">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2"><Briefcase className="text-[#3B82F6]" /> إدارة المساعدين (Assistants)</CardTitle>
                    <CardDescription>
                        هذا هو الكود الخاص بمساعديك لتسجيل الدخول. سيتمكنون من إدارة مقرراتك، التقويم، ونظام الحضور الخاص بك.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <p className="text-2xl font-mono p-4 bg-[#090D16] rounded-xl border border-[#1E293B] text-center tracking-widest text-[#3B82F6] font-bold shadow-inner tabular-nums">
                        {teacher?.assistantCode || 'جاري التحميل...'}
                    </p>
                </CardContent>
            </Card>

            <Card className="border-[#1E293B] bg-[#0F172A]">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <Users className="text-[#F59E0B]" /> المساعدون النشطون حالياً
                    </CardTitle>
                    <CardDescription>
                        قائمة المساعدين المنضمين لحسابك. يمكنك سحب الصلاحيات فوراً في أي وقت.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    {isAssistantsLoading ? (
                        <div className="space-y-3">
                            <Skeleton className="h-16 w-full" />
                            <Skeleton className="h-16 w-full" />
                        </div>
                    ) : !assistants || assistants.length === 0 ? (
                        <div className="text-center py-6 text-slate-400 border border-dashed border-[#1E293B] rounded-xl bg-[#090D16]/60 p-4">
                            <User className="mx-auto w-10 h-10 text-slate-500 mb-2" />
                            <p className="text-sm text-slate-300">لا يوجد مساعدون متصلون حالياً.</p>
                            <p className="text-xs text-slate-400 mt-1">شارك الكود أعلاه مع مساعديك للبدء.</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-[#1E293B] border border-[#1E293B] rounded-xl overflow-hidden bg-[#090D16]/40">
                            {assistants.map((asst) => (
                                <div key={asst.id} className="flex items-center justify-between p-4 bg-[#131C2E]/40 hover:bg-[#131C2E] transition-colors">
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-full bg-[#131C2E] flex items-center justify-center border border-[#1E293B] text-[#3B82F6]">
                                            <User className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <h4 className="font-medium text-foreground">{asst.name}</h4>
                                            {asst.joinedAt && (
                                                <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5 tabular-nums">
                                                    <Clock className="w-3 h-3" />
                                                    {new Date(asst.joinedAt).toLocaleDateString('ar-EG')}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        onClick={() => handleRemoveAssistant(asst.id, asst.name)}
                                        disabled={isRemoving !== null}
                                        title="إزالة المساعد"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
