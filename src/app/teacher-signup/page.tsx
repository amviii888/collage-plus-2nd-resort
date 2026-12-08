'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowLeft, Globe, Phone, MessageCircle, BookOpen, GraduationCap, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

const AuthHeader = () => {
  const { i18n } = useTranslation();
  const isArabic = i18n.language !== 'en';

  const toggleLanguage = () => {
    const newLang = isArabic ? 'en' : 'ar';
    i18n.changeLanguage(newLang);
  };

  return (
    <header className="px-4 sm:px-8 py-3.5 flex justify-between items-center border-b border-slate-200 dark:border-[#1E293B] backdrop-blur-md sticky top-0 z-40 bg-white/85 dark:bg-[#090D16]/90 shadow-xs">
      <Link href="/" className="flex items-center gap-2.5 group">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] p-0.5 shadow-md shadow-blue-500/20 flex items-center justify-center">
          <div className="w-full h-full bg-white dark:bg-[#131C2E] rounded-[9px] flex items-center justify-center">
            <BookOpen className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6] group-hover:scale-110 transition-transform" />
          </div>
        </div>
        <div className="flex flex-col">
          <span className="font-extrabold text-lg sm:text-xl tracking-tight text-[#0f172a] dark:text-slate-50">
            {isArabic ? 'ملخصاتي' : 'Mol5saty'}
          </span>
          <span className="text-[9px] text-[#D97706] dark:text-[#F59E0B] font-bold tracking-wider uppercase">
            {isArabic ? 'بوابة الأساتذة والدكاترة' : 'FACULTY ONBOARDING'}
          </span>
        </div>
      </Link>
      <div className="flex items-center gap-2 sm:gap-3">
        <button 
          onClick={toggleLanguage} 
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] hover:bg-slate-50 dark:hover:bg-[#1E293B] text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shadow-xs active:scale-95"
        >
          <Globe className="w-3.5 h-3.5 text-[#3B82F6]"/>
          <span>{isArabic ? 'English' : 'عربي'}</span>
        </button>
        <Link 
          href="/signup-options" 
          className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#2563EB] px-3 py-1.5 border border-slate-300 dark:border-[#1E293B] hover:border-[#2563EB] bg-white dark:bg-[#131C2E] rounded-xl transition-all shadow-xs"
        >
          {isArabic ? 'تغيير الدور' : 'Change Role'}
        </Link>
      </div>
    </header>
  );
};

export default function TeacherSignupContactPage() {
  const { i18n } = useTranslation();
  const isArabic = i18n.language !== 'en';

  return (
    <div dir={isArabic ? 'rtl' : 'ltr'} className={cn("min-h-screen bg-slate-50 dark:bg-[#090D16] text-[#0f172a] dark:text-slate-100 selection:bg-[#2563EB] selection:text-white flex flex-col justify-between transition-colors")}>
      <AuthHeader />
      <div className="flex flex-col flex-1 items-center justify-center p-4 py-12 max-w-xl mx-auto w-full">
        
        {/* Contact Info Card */}
        <Card className="w-full bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-[#1E293B] shadow-xl shadow-blue-900/5 text-center rounded-3xl p-4 sm:p-6">
          <CardHeader className="pb-4">
            <div className="flex flex-col items-center justify-center gap-3">
              <div className="w-16 h-16 rounded-2xl bg-blue-50 dark:bg-[#2563EB]/15 border border-blue-100 dark:border-[#3B82F6]/30 flex items-center justify-center text-[#2563EB] dark:text-[#3B82F6] shadow-xs">
                <GraduationCap className="w-9 h-9" />
              </div>
              <div>
                <CardTitle className="text-2xl font-black text-[#0f172a] dark:text-slate-50">
                  {isArabic ? 'انضمام الأساتذة ودكاترة الجامعات' : 'Join as a University Professor / Doctor'}
                </CardTitle>
                <CardDescription className="text-sm text-slate-600 dark:text-slate-400 mt-2 max-w-md mx-auto">
                  {isArabic 
                    ? 'لفتح قناة أكاديمية، رفع محاضرات الفيديو المحمية، وإدارة طلاب الكليات، يرجى التواصل مع فريق التنسيق الأكاديمي.'
                    : 'To establish your verified academic channel, upload DRM-protected lectures, and enroll students, contact our academic onboarding team.'}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-2">
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <a 
                href="https://wa.me/201201921424" 
                target="_blank" 
                rel="noopener noreferrer" 
                className="flex items-center justify-center gap-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white p-3.5 rounded-xl transition-all font-bold text-sm shadow-md shadow-blue-500/20 flex-1"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp: 01201921424</span>
              </a>
              <a 
                href="tel:01201921424" 
                className="flex items-center justify-center gap-2 bg-slate-900 dark:bg-[#0F172A] hover:bg-slate-800 border border-slate-800 dark:border-[#1E293B] text-white p-3.5 rounded-xl transition-all font-bold text-sm shadow-xs flex-1"
              >
                <Phone className="w-4 h-4 text-[#F59E0B]" />
                <span>Call: 01201921424</span>
              </a>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-[#1E293B] text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#F59E0B]" />
              <span>{isArabic ? 'اعتماد أكاديمي فوري لأساتذة الجامعات' : 'Instant Academic Verification for Faculty Staff'}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <footer className="px-6 py-4 border-t border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#090D16] text-xs max-w-xl mx-auto w-full text-center text-slate-500 dark:text-slate-400">
        {isArabic ? '© 2026 ملخصاتي — بوابة الأساتذة وأعضاء هيئة التدريس' : '© 2026 Mol5saty Academic Portal — Faculty Onboarding'}
      </footer>
    </div>
  );
}
