'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { 
  ShieldAlert, 
  Sparkles, 
  Volume2, 
  VolumeX, 
  Move, 
  Eye, 
  Save, 
  RotateCcw, 
  Smartphone, 
  Check, 
  Flame, 
  Tv, 
  Compass, 
  Maximize2,
  Lock,
  Play,
  QrCode
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { type DynamicWatermarkConfig, DEFAULT_WATERMARK_CONFIG } from '@/lib/watermark-types';
import { DynamicWatermark } from '@/components/security/DynamicWatermark';

interface WatermarkStudioTabProps {
  teacherId?: string;
  firestore?: any;
  teacherData?: any;
}

export function WatermarkStudioTab({
  teacherId,
  firestore,
  teacherData,
}: WatermarkStudioTabProps) {
  const { toast } = useToast();
  const [config, setConfig] = useState<DynamicWatermarkConfig>(DEFAULT_WATERMARK_CONFIG);
  const [isSaving, setIsSaving] = useState(false);
  const [isTestingSpeech, setIsTestingSpeech] = useState(false);

  // Dragging in live preview
  const previewRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Load saved watermark configuration on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const teacherKey = teacherId ? `prof_watermark_${teacherId}` : null;
    const cached = (teacherKey && localStorage.getItem(teacherKey)) ||
                   localStorage.getItem('app_active_watermark_config');

    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        setConfig({ ...DEFAULT_WATERMARK_CONFIG, ...parsed });
      } catch (e) {}
    } else if (teacherData?.watermarkConfig) {
      setConfig({ ...DEFAULT_WATERMARK_CONFIG, ...teacherData.watermarkConfig });
    }
  }, [teacherId, teacherData]);

  // Helper updater
  const updateConfig = (patch: Partial<DynamicWatermarkConfig>) => {
    setConfig(prev => ({ ...prev, ...patch }));
  };

  // Test Speech locally with natural Arabic voice auto-selection & voice personalities
  const handleTestSpeech = () => {
    if (typeof window === 'undefined') return;

    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      toast({
        title: 'محرك الصوت غير مدعوم في المتصفح',
        description: 'متصفحك الحالي لا يدعم Web Speech API. يرجى استخدام متصفح حديث (Chrome / Edge / Safari).',
        variant: 'destructive',
      });
      return;
    }

    try {
      setIsTestingSpeech(true);
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.cancel();

      const uniSample = config.showUniversity ? '، جامعة القاهرة' : '';
      const sampleText = `تنبيه أمني. محتوى مرخص للطالب أحمد محمود رضوان، كود الطالب 2026-94، هاتف 01099887766${uniSample}.`;
      const utterance = new SpeechSynthesisUtterance(sampleText);

      utterance.pitch = 1.0;
      utterance.rate = 0.94;
      utterance.volume = 1.0;
      utterance.lang = 'ar-SA';

      const assignVoiceAndSpeak = () => {
        try {
          const voices = window.speechSynthesis.getVoices();
          const arVoices = voices.filter(
            (v) =>
              v.lang.startsWith('ar') ||
              v.name.toLowerCase().includes('arabic') ||
              v.lang.includes('ar-EG') ||
              v.lang.includes('ar-SA')
          );

          if (arVoices.length > 0) {
            utterance.voice = arVoices[0];
          }

          utterance.onend = () => setIsTestingSpeech(false);
          utterance.onerror = (err) => {
            console.warn('Utterance error:', err);
            setIsTestingSpeech(false);
          };

          window.speechSynthesis.speak(utterance);
          toast({
            title: '🔊 جاري تجربة البصمة الصوتية',
            description: 'تم تشغيل البصمة الصوتية التجريبية بنجاح.',
          });
        } catch (e: any) {
          setIsTestingSpeech(false);
          toast({
            title: 'تنبيه محرك الصوت',
            description: 'تعذر تشغيل الصوت تلقائياً. تأكد من تفعيل أذونات الصوت في جهازك.',
            variant: 'destructive',
          });
        }
      };

      const initialVoices = window.speechSynthesis.getVoices();
      if (initialVoices.length === 0) {
        window.speechSynthesis.onvoiceschanged = () => {
          assignVoiceAndSpeak();
          window.speechSynthesis.onvoiceschanged = null;
        };
        // Fallback speak in case onvoiceschanged does not fire
        setTimeout(() => {
          if (window.speechSynthesis.speaking) return;
          assignVoiceAndSpeak();
        }, 300);
      } else {
        assignVoiceAndSpeak();
      }
    } catch (e) {
      setIsTestingSpeech(false);
    }
  };

  // Drag-to-place handler for custom placement
  const handlePreviewMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (config.movementType !== 'fixed' || config.fixedPosition !== 'custom') return;
    setIsDragging(true);
    updatePositionFromMouse(e);
  };

  const handlePreviewMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updatePositionFromMouse(e);
  };

  const handlePreviewMouseUp = () => {
    if (isDragging) setIsDragging(false);
  };

  const updatePositionFromMouse = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!previewRef.current) return;
    const rect = previewRef.current.getBoundingClientRect();
    const x = Math.max(5, Math.min(85, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(5, Math.min(85, ((e.clientY - rect.top) / rect.height) * 100));
    updateConfig({ customX: Math.round(x), customY: Math.round(y) });
  };

  // Save watermark config to Firestore and localStorage
  const handleSaveWatermark = async () => {
    setIsSaving(true);
    try {
      if (typeof window !== 'undefined') {
        const payloadStr = JSON.stringify(config);
        if (teacherId) {
          localStorage.setItem(`prof_watermark_${teacherId}`, payloadStr);
        }
        localStorage.setItem('app_active_watermark_config', payloadStr);
        window.dispatchEvent(new Event('app_watermark_changed'));
      }

      if (firestore && teacherId) {
        const teacherRef = doc(firestore, 'teachers', teacherId);
        await setDoc(teacherRef, {
          watermarkConfig: {
            ...config,
            updatedAt: serverTimestamp(),
          },
        }, { merge: true });
      }

      toast({
        title: '🛡️ تم حفظ ونشر إعدادات العلامة المائية بنجاح!',
        description: 'ستظهر العلامة المائية تلقائياً لجميع طلابك عند تشغيل أي فيديو في كافة كورساتك.',
      });
    } catch (e: any) {
      toast({
        title: 'فشل في حفظ العلامة المائية',
        description: e.message || 'حدث خطأ أثناء الحفظ',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-[#131C2E] via-[#0F172A] to-[#131C2E] border border-[#1E293B] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <h2 className="text-lg sm:text-xl font-black text-white">
              العلامة المائية الديناميكية الفائقة (Ultra Dynamic Watermark)
            </h2>
          </div>
          <p className="text-xs text-slate-300">
            حماية متقدمة ومضادة للقرصنة والتصوير بالكاميرات؛ تُطبق تلقائياً على كل فيديو تنشره بدون أي خطوات إضافية من الطالب.
          </p>
        </div>

        <Button
          onClick={handleSaveWatermark}
          disabled={isSaving}
          className="bg-[#2563EB] hover:bg-blue-700 text-white font-black text-xs sm:text-sm h-11 px-6 rounded-2xl shadow-lg shadow-blue-600/25 shrink-0 flex items-center gap-2 cursor-pointer"
        >
          {isSaving ? <RotateCcw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>{isSaving ? 'جارٍ النشر والتثبيت...' : 'حفظ وتفعيل العلامة المائية لجميع الفيديوهات'}</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Controls (7 Cols) */}
        <div className="lg:col-span-7 space-y-6">

          {/* 1. Watermark Main Master Switch & Data Fields */}
          <Card className="bg-[#131C2E] border-[#1E293B] text-white rounded-3xl shadow-xl">
            <CardHeader className="pb-3 border-b border-[#1E293B]">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>بيانات الطالب المضمنة في العلامة</span>
                </CardTitle>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-400">تفعيل العلامة:</span>
                  <Switch
                    checked={config.enabled}
                    onCheckedChange={(checked) => updateConfig({ enabled: checked })}
                  />
                </div>
              </div>
              <CardDescription className="text-xs text-slate-400">
                جميع هذه الحقول مفعلة افتراضياً للتعرف الفوري على هوية مسرّب الفيديو. يمكنك تخصيص ما تود إظهاره.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between p-3 rounded-2xl bg-[#090D16] border border-[#1E293B]">
                  <div className="space-y-0.5">
                    <Label className="text-xs font-bold text-slate-200">رقم الهاتف</Label>
                    <p className="text-[10px] text-slate-400">يظهر رقم هاتف الطالب المسجل</p>
                  </div>
                  <Switch
                    checked={config.showPhone}
                    onCheckedChange={(v) => updateConfig({ showPhone: v })}
                  />
                </div>

                <div className="flex items-center justify-between p-3 rounded-2xl bg-[#090D16] border border-[#1E293B]">
                  <div className="space-y-0.5">
                    <Label className="text-xs font-bold text-slate-200">الاسم بالكامل</Label>
                    <p className="text-[10px] text-slate-400">الاسم الثلاثي أو المعتمد للطالب</p>
                  </div>
                  <Switch
                    checked={config.showName}
                    onCheckedChange={(v) => updateConfig({ showName: v })}
                  />
                </div>

                <div className="flex items-center justify-between p-3 rounded-2xl bg-[#090D16] border border-[#1E293B]">
                  <div className="space-y-0.5">
                    <Label className="text-xs font-bold text-slate-200">كود الطالب الأكاديمي</Label>
                    <p className="text-[10px] text-slate-400">الباركود والرقم التعريفي الفريد</p>
                  </div>
                  <Switch
                    checked={config.showStudentCode}
                    onCheckedChange={(v) => updateConfig({ showStudentCode: v })}
                  />
                </div>

                <div className="flex items-start justify-between p-3.5 rounded-2xl bg-[#090D16] border border-[#1E293B]">
                  <div className="space-y-1 pe-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Label className="text-xs font-bold text-slate-200">الجامعة / الكلية</Label>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 font-medium">
                        تلقائي من بروفايل الطالب 🎓
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      تُجلب الجامعة والكلية تلقائياً وبشكل ديناميكي من الملف الشخصي للطالب الذي يشاهد الفيديو حالياً؛ يرى كل طالب جامعته المقيد بها لمنع تسريب المحتوى، دون أي تدخل من المعلم.
                    </p>
                  </div>
                  <Switch
                    checked={config.showUniversity}
                    onCheckedChange={(v) => updateConfig({ showUniversity: v })}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-slate-300">نص أمني إضافي مخصص (اختياري)</Label>
                <Input
                  value={config.customText || ''}
                  onChange={(e) => updateConfig({ customText: e.target.value })}
                  placeholder="مثال: ملكية فكرية خاصة - يعاقب القانون على إعادة النشر"
                  className="bg-[#090D16] border-[#1E293B] text-xs text-white"
                />
              </div>

              {/* Diagonal Text Stamp Customization Box */}
              <div className="p-4 rounded-2xl bg-[#090D16] border border-[#1E293B] space-y-4 pt-3">
                <div className="space-y-1 border-b border-[#1E293B] pb-2.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-blue-400">
                      تخصيص البصمة النصية التكرارية المائلة
                    </span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      تكراري مضاد للتصوير
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    الختم النصي المائل الذي يظهر تكرارياً على طول الفيديو بحجم عريض. رقم الهاتف يكون مفعّلاً افتراضياً وبشكل إلزامي.
                  </p>
                </div>

                {/* Opacity slider for diagonal text stamp */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <Label className="text-slate-300">شفافية البصمة المائلة:</Label>
                    <span className="font-mono text-amber-400 font-bold tabular-nums">{Math.round((config.textStampOpacity ?? 0.40) * 100)}%</span>
                  </div>
                  <Slider
                    min={0.10}
                    max={0.90}
                    step={0.05}
                    value={[config.textStampOpacity ?? 0.40]}
                    onValueChange={([val]) => updateConfig({ textStampOpacity: val })}
                  />
                </div>

                {/* Data switches for diagonal text stamp */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#131C2E] border border-[#1E293B]">
                    <div className="space-y-0.5">
                      <Label className="text-[11px] font-bold text-slate-200">رقم الهاتف (إلزامي افتراضياً)</Label>
                      <p className="text-[9px] text-slate-400">إظهار رقم الهاتف في البصمة المائلة</p>
                    </div>
                    <Switch
                      checked={config.stampShowPhone ?? true}
                      onCheckedChange={(v) => updateConfig({ stampShowPhone: v })}
                    />
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#131C2E] border border-[#1E293B]">
                    <div className="space-y-0.5">
                      <Label className="text-[11px] font-bold text-slate-200">الاسم بالكامل</Label>
                      <p className="text-[9px] text-slate-400">إظهار اسم الطالب في البصمة المائلة</p>
                    </div>
                    <Switch
                      checked={config.stampShowName ?? true}
                      onCheckedChange={(v) => updateConfig({ stampShowName: v })}
                    />
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#131C2E] border border-[#1E293B]">
                    <div className="space-y-0.5">
                      <Label className="text-[11px] font-bold text-slate-200">كود الطالب الأكاديمي</Label>
                      <p className="text-[9px] text-slate-400">إظهار الكود الأكاديمي في البصمة المائلة</p>
                    </div>
                    <Switch
                      checked={config.stampShowStudentCode ?? true}
                      onCheckedChange={(v) => updateConfig({ stampShowStudentCode: v })}
                    />
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#131C2E] border border-[#1E293B]">
                    <div className="space-y-0.5">
                      <Label className="text-[11px] font-bold text-slate-200">الجامعة / الكلية</Label>
                      <p className="text-[9px] text-slate-400">إظهار الجامعة في البصمة المائلة</p>
                    </div>
                    <Switch
                      checked={config.stampShowUniversity ?? false}
                      onCheckedChange={(v) => updateConfig({ stampShowUniversity: v })}
                    />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 2. Movement & Animations Modes (3 Unique Types) */}
          <Card className="bg-[#131C2E] border-[#1E293B] text-white rounded-3xl shadow-xl">
            <CardHeader className="pb-3 border-b border-[#1E293B]">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Move className="w-4 h-4 text-blue-400" />
                <span>نمط الحركة الذكية والأنيميشن</span>
              </CardTitle>
              <CardDescription className="text-xs text-slate-400">
                اختيار أي نمط حركة يعطل التثبيت اليدوي لمقاومة محاولات القص والتسجيل الخارجي بكفاءة 100%.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 1. Wandering / DVD Bounce */}
                <div 
                  onClick={() => updateConfig({ movementType: 'wandering' })}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                    config.movementType === 'wandering'
                      ? 'bg-blue-500/15 border-blue-500 shadow-md shadow-blue-500/15'
                      : 'bg-[#090D16] border-[#1E293B] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <Tv className={`w-4 h-4 ${config.movementType === 'wandering' ? 'text-blue-400' : 'text-slate-400'}`} />
                    <span className="text-xs font-bold text-white">الرحّالة المرتد (حركة DVD)</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    يتحرك باستمرار في اتجاهات مختلفة ويرتد من حواف الشاشة بسلاسة، مما يجعل قص الفيديو مستحيلاً.
                  </p>
                </div>

                {/* 2. Corner Cycling */}
                <div 
                  onClick={() => updateConfig({ movementType: 'corner_cycle' })}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                    config.movementType === 'corner_cycle'
                      ? 'bg-amber-500/15 border-amber-500 shadow-md shadow-amber-500/15'
                      : 'bg-[#090D16] border-[#1E293B] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <Compass className={`w-4 h-4 ${config.movementType === 'corner_cycle' ? 'text-amber-400' : 'text-slate-400'}`} />
                    <span className="text-xs font-bold text-white">القفز بين الزوايا</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    يقفز تلقائياً بين الزوايا الأربع والمنتصف بشكل غير متوقع ومباغت لملتقطي الشاشة.
                  </p>
                </div>

                {/* 3. Floating Pulse (Up/Down + Resizing) */}
                <div 
                  onClick={() => updateConfig({ movementType: 'floating_pulse' })}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                    config.movementType === 'floating_pulse'
                      ? 'bg-blue-500/15 border-blue-500 shadow-md shadow-blue-500/15'
                      : 'bg-[#090D16] border-[#1E293B] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <Flame className={`w-4 h-4 ${config.movementType === 'floating_pulse' ? 'text-blue-400' : 'text-slate-400'}`} />
                    <span className="text-xs font-bold text-white">الطفو والنبض الديناميكي</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    يطفو صعوداً وهبوطاً ويتغير حجمه ويكبر ويصغر بنعومة ديناميكية متصلة.
                  </p>
                </div>

                {/* 4. Fixed / Custom Position */}
                <div 
                  onClick={() => updateConfig({ movementType: 'fixed' })}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                    config.movementType === 'fixed'
                      ? 'bg-amber-500/15 border-amber-500 shadow-md shadow-amber-500/15'
                      : 'bg-[#090D16] border-[#1E293B] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <Lock className={`w-4 h-4 ${config.movementType === 'fixed' ? 'text-amber-400' : 'text-slate-400'}`} />
                    <span className="text-xs font-bold text-white">موضع ثابت ومخصص</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    تثبيت العلامة في مكان محدد (المنتصف، الزوايا، أو سحبها يدوياً إلى أي إحداثية تريدها).
                  </p>
                </div>
              </div>

              {/* Movement Speed Control */}
              <div className="p-3.5 rounded-2xl bg-[#090D16] border border-[#1E293B] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Move className="w-3.5 h-3.5 text-amber-400" />
                    <Label className="text-xs font-bold text-white">سرعة حركة العلامة المائية:</Label>
                  </div>
                  <span className="text-[10px] text-amber-400 font-mono font-bold tabular-nums">
                    {config.movementSpeed === 'ultra_slow'
                      ? '0.2x بطيء جداً'
                      : config.movementSpeed === 'slow'
                      ? '0.5x بطيء'
                      : config.movementSpeed === 'fast'
                      ? '2.0x سريع'
                      : config.movementSpeed === 'ultra_fast'
                      ? '3.2x فائق السرعة'
                      : '1.0x عادي'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { key: 'ultra_slow', label: 'بطيء جداً (0.2x)' },
                    { key: 'slow', label: 'بطيء (0.5x)' },
                    { key: 'normal', label: 'عادي (1.0x)' },
                    { key: 'fast', label: 'سريع (2.0x)' },
                    { key: 'ultra_fast', label: 'فائق السرعة (3.2x)' },
                  ].map(spd => (
                    <button
                      key={spd.key}
                      type="button"
                      onClick={() => updateConfig({ movementSpeed: spd.key as any })}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                        (config.movementSpeed || 'normal') === spd.key
                          ? 'bg-blue-500/20 border-blue-500 text-blue-300'
                          : 'bg-[#131C2E] border-[#1E293B] text-slate-400 hover:text-white'
                      }`}
                    >
                      {spd.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fixed Placement Position Selector (Only if fixed is chosen) */}
              {config.movementType === 'fixed' ? (
                <div className="p-3.5 rounded-2xl bg-[#090D16] border border-[#1E293B] space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-amber-400">تحديد موضع التثبيت:</Label>
                    <span className="text-[10px] text-slate-400">يمكنك أيضاً سحب العلامة في شاشة المعاينة</span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {[
                      { key: 'center', label: 'في المنتصف' },
                      { key: 'top-left', label: 'أعلى اليسار' },
                      { key: 'top-right', label: 'أعلى اليمين' },
                      { key: 'bottom-left', label: 'أسفل اليسار' },
                      { key: 'bottom-right', label: 'أسفل اليمين' },
                      { key: 'custom', label: 'سحب مخصص' },
                    ].map(pos => (
                      <button
                        key={pos.key}
                        type="button"
                        onClick={() => updateConfig({ fixedPosition: pos.key as any })}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                          config.fixedPosition === pos.key
                            ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                            : 'bg-[#131C2E] border-[#1E293B] text-slate-400 hover:text-white'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-[#090D16] border border-[#1E293B] text-[11px] text-slate-400 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-slate-500" />
                  <span>تم تعطيل التثبيت الموضعي اليدوي تلقائياً لأنك اخترت نمط حركة ديناميكي نشط.</span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 3. Sizing, Opacity, Colors & Borders */}
          <Card className="bg-[#131C2E] border-[#1E293B] text-white rounded-3xl shadow-xl">
            <CardHeader className="pb-3 border-b border-[#1E293B]">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Maximize2 className="w-4 h-4 text-blue-400" />
                <span>الحجم، الشفافية، والألوان والإطارات</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-5">
              {/* Sizing Slider */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <Label className="text-slate-300">مقياس الحجم:</Label>
                  <span className="font-mono text-blue-400 font-bold tabular-nums">{Math.round((config.scale || 1.0) * 100)}%</span>
                </div>
                <Slider
                  min={0.6}
                  max={2.5}
                  step={0.1}
                  value={[config.scale || 1.0]}
                  onValueChange={([val]) => updateConfig({ scale: val })}
                />
              </div>

              {/* Opacity Slider */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <Label className="text-slate-300">درجة الشفافية:</Label>
                  <span className="font-mono text-amber-400 font-bold tabular-nums">{Math.round((config.opacity || 0.5) * 100)}%</span>
                </div>
                <Slider
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={[config.opacity || 0.5]}
                  onValueChange={([val]) => updateConfig({ opacity: val })}
                />
              </div>

              {/* Colors: Text & Background */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">لون النص</Label>
                  <div className="flex gap-2">
                    <Input
                      type="color"
                      value={config.textColor || '#3b82f6'}
                      onChange={(e) => updateConfig({ textColor: e.target.value })}
                      className="bg-[#090D16] border-[#1E293B] w-10 h-9 p-0.5 cursor-pointer shrink-0"
                    />
                    <Input
                      type="text"
                      value={config.textColor || '#3b82f6'}
                      onChange={(e) => updateConfig({ textColor: e.target.value })}
                      className="bg-[#090D16] border-[#1E293B] text-xs font-mono h-9"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">لون خلفية العلامة</Label>
                  <Select 
                    value={config.bgColor || 'rgba(0, 0, 0, 0.65)'} 
                    onValueChange={(v) => updateConfig({ bgColor: v })}
                  >
                    <SelectTrigger className="bg-[#090D16] border-[#1E293B] text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[#131C2E] border-[#1E293B] text-white">
                      <SelectItem value="rgba(0, 0, 0, 0.65)">داكن معتم (65%)</SelectItem>
                      <SelectItem value="rgba(0, 0, 0, 0.35)">داكن خفيف (35%)</SelectItem>
                      <SelectItem value="transparent">بدون خلفية (شفاف تماماً)</SelectItem>
                      <SelectItem value="#0F172A">كحلي داكن (#0F172A)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Moving Badge Frame Shape Selection */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-blue-300">شكل وهيكل إطار الشارة المتحركة:</Label>
                  <span className="text-[10px] text-slate-400">تخصيص الشكل الهندسي للإطار</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { key: 'none', label: 'بدون إطار' },
                    { key: 'thin', label: 'إطار ناعم' },
                    { key: 'glow', label: 'توهج نيوني' },
                    { key: 'rounded_card', label: 'كارت محمي' },
                    { key: 'thick', label: 'إطار عريض' },
                  ].map(f => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => updateConfig({ frameShape: f.key as any, borderStyle: (f.key === 'glow' ? 'glow' : f.key === 'none' ? 'none' : 'thin') as any })}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                        (config.frameShape || config.borderStyle || 'thin') === f.key
                          ? 'bg-blue-500/20 border-blue-500 text-blue-300'
                          : 'bg-[#090D16] border-[#1E293B] text-slate-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Moving Badge Frame Border Color */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-slate-300">لون إطار الشارة:</Label>
                  <span className="text-[10px] text-slate-400 font-mono font-bold" style={{ color: config.frameColor || config.borderColor || '#3b82f6' }}>
                    {config.frameColor || config.borderColor || '#3b82f6'}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Input
                      type="color"
                      value={config.frameColor || config.borderColor || '#3b82f6'}
                      onChange={(e) => updateConfig({ frameColor: e.target.value, borderColor: e.target.value })}
                      className="bg-[#090D16] border-[#1E293B] w-10 h-9 p-0.5 cursor-pointer shrink-0"
                    />
                    <Input
                      type="text"
                      value={config.frameColor || config.borderColor || '#3b82f6'}
                      onChange={(e) => updateConfig({ frameColor: e.target.value, borderColor: e.target.value })}
                      className="bg-[#090D16] border-[#1E293B] text-xs font-mono h-9 w-28"
                    />
                  </div>
                  
                  {/* Preset Color Pills */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                      { hex: '#3b82f6', name: 'أزرق ملكي' },
                      { hex: '#f59e0b', name: 'عنبر دافئ' },
                      { hex: '#22c55e', name: 'أخضر' },
                      { hex: '#ef4444', name: 'أحمر' },
                      { hex: '#a855f7', name: 'بنفسجي' },
                      { hex: '#ffffff', name: 'أبيض' },
                      { hex: '#64748b', name: 'رمادي' },
                    ].map(clr => (
                      <button
                        key={clr.hex}
                        type="button"
                        onClick={() => updateConfig({ frameColor: clr.hex, borderColor: clr.hex })}
                        className="w-7 h-7 rounded-lg border border-[#1E293B] hover:scale-110 transition-transform relative flex items-center justify-center cursor-pointer"
                        style={{ backgroundColor: clr.hex }}
                        title={clr.name}
                      >
                        {(config.frameColor || config.borderColor) === clr.hex && (
                          <Check className={`w-3.5 h-3.5 ${clr.hex === '#ffffff' ? 'text-black' : 'text-white'}`} />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 4. Special Security: Flickering & Audio Watermark (TTS) */}
          <Card className="bg-[#131C2E] border-[#1E293B] text-white rounded-3xl shadow-xl">
            <CardHeader className="pb-3 border-b border-[#1E293B]">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-400" />
                <span>الخواص السرية الفائقة: الوميض المفاجئ والقراءة الصوتية</span>
              </CardTitle>
              <CardDescription className="text-xs text-slate-400">
                تقنيات متقدمة لمنع تصوير الفيديو من شاشات أخرى أو تسجيل الصوت بدون إذن.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              {/* Flickering */}
              <div className="p-4 rounded-2xl bg-[#090D16] border border-[#1E293B] flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white">الوميض المفاجئ المباغت</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      وميض أمان
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    تكون العلامة شفافة وهادئة، وفجأة تومض بوضوح 100% لثانيتين لحرق بيانات الطالب في الكاميرا، ثم تعود لطبيعتها.
                  </p>
                </div>
                <Switch
                  checked={config.flickerEnabled}
                  onCheckedChange={(v) => updateConfig({ flickerEnabled: v })}
                />
              </div>

              {/* Audio TTS Watermark */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-[#090D16] to-blue-950/35 border border-blue-500/30 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Volume2 className="w-4 h-4 text-blue-400" />
                      <span className="text-xs font-bold text-white">العلامة المائية الصوتية</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
                        مجاني 100%
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      يقرأ النظام تلقائياً بيانات الطالب وبصمته بصوت مسموع فور بدء تشغيل الفيديو ثم يتكرر حسب الفاصل الزمني المختار لحرق أي تسجيل للشاشة.
                    </p>
                  </div>
                  <Switch
                    checked={config.ttsEnabled}
                    onCheckedChange={(v) => updateConfig({ 
                      ttsEnabled: v,
                      ttsIntervalMinutes: config.ttsIntervalMinutes && config.ttsIntervalMinutes > 0 ? config.ttsIntervalMinutes : 15,
                      ttsAutoStart: true
                    })}
                  />
                </div>

                {config.ttsEnabled && (
                  <div className="pt-3 border-t border-[#1E293B] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-300">تكرار القراءة الصوتية:</Label>
                      <Select 
                        value={String(config.ttsIntervalMinutes || 15)} 
                        onValueChange={(v) => updateConfig({ ttsIntervalMinutes: Number(v) as any })}
                      >
                        <SelectTrigger className="bg-[#090D16] border-[#1E293B] text-xs w-52">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-[#131C2E] border-[#1E293B] text-white">
                          <SelectItem value="5">كل 5 دقائق (مكثف)</SelectItem>
                          <SelectItem value="10">كل 10 دقائق</SelectItem>
                          <SelectItem value="15">كل 15 دقيقة (الموصى به)</SelectItem>
                          <SelectItem value="30">كل 30 دقيقة (نصف ساعة)</SelectItem>
                          <SelectItem value="60">كل 60 دقيقة (ساعة كاملة)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleTestSpeech}
                        disabled={isTestingSpeech}
                        className="border-blue-500/40 bg-blue-950/40 text-blue-300 hover:bg-blue-900/50 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        {isTestingSpeech ? <Volume2 className="w-3.5 h-3.5 animate-pulse" /> : <Play className="w-3.5 h-3.5" />}
                        <span>{isTestingSpeech ? 'جاري القراءة بصوت مسموع...' : 'اختبار الصوت الآن'}</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Anti-Inspect & Tamper Shield (Fortress Guard) */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-[#090D16] to-red-950/30 border border-red-500/30 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <ShieldAlert className="w-4 h-4 text-red-400" />
                      <span className="text-xs font-bold text-white">درع الحظر المشدد ضد الفحص</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 font-bold">
                        حماية قصوى
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      حماية قصوى تمنع فتح أدوات الفحص أو حذف عنصر العلامة المائية من كود الصفحة للحصول على الفيديو خام.
                    </p>
                  </div>
                  <Switch
                    checked={config.antiTamperShieldEnabled ?? true}
                    onCheckedChange={(v) => updateConfig({ antiTamperShieldEnabled: v })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#1E293B] text-[11px]">
                  <div className="p-2.5 rounded-xl bg-[#131C2E] border border-[#1E293B] space-y-1">
                    <span className="font-bold text-red-400 flex items-center gap-1">🔒 إغلاق Inspect & F12</span>
                    <p className="text-[10px] text-slate-400">تعطيل الزر الأيمن واختصارات الفحص (F12, Ctrl+Shift+I, DevTools).</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#131C2E] border border-[#1E293B] space-y-1">
                    <span className="font-bold text-amber-400 flex items-center gap-1">⚡ مراقبة الحذف والتعديل</span>
                    <p className="text-[10px] text-slate-400">نظام مراقبة يقفل المشغل فوراً إذا حُذف العنصر أو غُيرت شفافيته.</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#131C2E] border border-[#1E293B] space-y-1">
                    <span className="font-bold text-blue-400 flex items-center gap-1">🎨 ختم Canvas مباشر</span>
                    <p className="text-[10px] text-slate-400">رسم بصمة الطالب مباشرة على بكسلات الشاشة بطريقة غير قابلة للإزالة.</p>
                  </div>
                </div>
              </div>

              {/* High-Res QR Verification Pass Stamp Controls */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-[#090D16] to-amber-950/20 border border-amber-500/30 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <QrCode className="w-4 h-4 text-amber-400" />
                      <span className="text-xs font-bold text-white">ختم التوثيق الرقمي عالي الدقة (QR)</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      يُظهر ختم QR تفاعلي مدمج برمز الطالب في زاوية المشغل للتحقق السريع من ملكية المحتوى وبصمة العرض.
                    </p>
                  </div>
                  <Switch
                    checked={config.showQrStamp ?? true}
                    onCheckedChange={(v) => updateConfig({ showQrStamp: v })}
                  />
                </div>

                {(config.showQrStamp ?? true) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#1E293B]">
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-300">موقع ختم الـ QR على الشاشة:</Label>
                      <Select 
                        value={config.qrPosition || 'bottom-right'} 
                        onValueChange={(v) => updateConfig({ qrPosition: v as any })}
                      >
                        <SelectTrigger className="bg-[#131C2E] border-[#1E293B] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-[#131C2E] border-[#1E293B] text-white">
                          <SelectItem value="bottom-right">أسفل اليمين</SelectItem>
                          <SelectItem value="bottom-left">أسفل اليسار</SelectItem>
                          <SelectItem value="top-right">أعلى اليمين</SelectItem>
                          <SelectItem value="top-left">أعلى اليسار</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs text-slate-300">عنوان الختم الرقمي:</Label>
                      <Input
                        type="text"
                        value={config.qrPassTitle || 'SECURE DIGITAL PASS'}
                        onChange={(e) => updateConfig({ qrPassTitle: e.target.value })}
                        placeholder="SECURE DIGITAL PASS"
                        className="bg-[#131C2E] border-[#1E293B] text-xs font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Visual Theme Representation Card for Professor Profile */}
              <div className="p-4 rounded-2xl bg-[#090D16] border border-[#1E293B] space-y-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <span className="text-xs font-bold text-white">المعاينة البصرية لثيم البروفايل</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      محاكاة حية لمعاينة شكل بروفايلك الأكاديمي والخلفية والكروت كما تظهر للطلاب عند زيارة بروفايلك.
                    </p>
                  </div>
                </div>

                {/* Theme Selector Switches */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1E293B]">
                  {[
                    { id: 'sapphire', label: 'الأزرق الملكي 🔵', color: 'from-blue-500/20 via-[#090D16] to-[#090D16]', border: 'border-blue-500/40', accent: 'text-blue-400' },
                    { id: 'amber', label: 'العنبر الصحراوي 🟧', color: 'from-amber-500/20 via-[#090D16] to-[#090D16]', border: 'border-amber-500/40', accent: 'text-amber-400' },
                    { id: 'emerald', label: 'الزمردي 🟢', color: 'from-emerald-500/20 via-[#090D16] to-[#090D16]', border: 'border-emerald-500/40', accent: 'text-emerald-400' },
                    { id: 'obsidian', label: 'الظلام العميق ⬛', color: 'from-[#131C2E] via-[#090D16] to-[#090D16]', border: 'border-[#1E293B]', accent: 'text-slate-300' },
                    { id: 'violet', label: 'البنفسجي الملكي 🟣', color: 'from-purple-500/20 via-[#090D16] to-[#090D16]', border: 'border-purple-500/40', accent: 'text-purple-400' },
                  ].map((themeItem) => (
                    <button
                      key={themeItem.id}
                      type="button"
                      onClick={() => {
                        updateConfig({ profileTheme: themeItem.id as any });
                        localStorage.setItem('app_active_global_theme', themeItem.id);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                        (config.profileTheme || 'sapphire') === themeItem.id
                          ? 'bg-[#131C2E] text-white border-blue-500 ring-2 ring-blue-500/30'
                          : 'bg-[#0F172A] text-slate-400 border-[#1E293B] hover:text-white'
                      }`}
                    >
                      {themeItem.label}
                    </button>
                  ))}
                </div>

                {/* Accurate Mini Visual Mockup of Teacher Profile */}
                <div className={`relative p-5 rounded-2xl bg-gradient-to-b ${
                  config.profileTheme === 'emerald' ? 'from-emerald-950/40 via-[#090D16] to-[#090D16] border-emerald-500/30' :
                  config.profileTheme === 'amber' ? 'from-amber-950/40 via-[#090D16] to-[#090D16] border-amber-500/30' :
                  config.profileTheme === 'obsidian' ? 'from-[#131C2E] via-[#090D16] to-[#090D16] border-[#1E293B]' :
                  config.profileTheme === 'violet' ? 'from-purple-950/40 via-[#090D16] to-[#090D16] border-purple-500/30' :
                  'from-blue-950/40 via-[#090D16] to-[#090D16] border-blue-500/30'
                } border shadow-2xl space-y-4 overflow-hidden`}>
                  {/* Background Radial Glow & Technical Point Grid */}
                  <div className="absolute inset-0 bg-[radial-gradient(#3b82f6_1px,transparent_1px)] [background-size:16px_16px] opacity-10 pointer-events-none" />

                  <div className="relative z-10 flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#131C2E] border border-blue-500/40 flex items-center justify-center overflow-hidden shadow-lg">
                      {teacherData?.avatarUrl || teacherData?.customAvatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img 
                          src={teacherData?.avatarUrl || teacherData?.customAvatar || '/icons/professors/387869340_817871683671250_6351633986100870309_n.jpg'} 
                          alt="Prof" 
                          className="w-full h-full object-cover" 
                        />
                      ) : (
                        <span className="text-lg font-black text-blue-400">
                          {teacherData?.name?.charAt(0) || 'أ'}
                        </span>
                      )}
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-white flex items-center gap-1.5">
                        <span>{teacherData?.name || 'الأستاذ د. أحمد رضوان'}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
                          موثق ✓
                        </span>
                      </h4>
                      <p className="text-[11px] text-slate-400">أستاذ المادة والتخصص الأكاديمي • +1,240 طالب مسجل</p>
                    </div>
                  </div>

                  {/* Sample Course Card in Theme */}
                  <div className="relative z-10 p-3 rounded-xl bg-[#131C2E]/90 border border-[#1E293B] flex items-center justify-between text-xs">
                    <div className="space-y-0.5">
                      <span className="font-bold text-white text-[11px]">كورسات الأستاذ المعروضة للطلاب:</span>
                      <p className="text-[10px] text-slate-400">المحاضرة الشاملة والتطبيقات العملية (معاينة نمط الكروت)</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-300 font-bold text-[10px]">
                      نشط للمشاهدة
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Live Video Player Preview (5 Cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="sticky top-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-blue-400" />
                <span>المعاينة الحية التفاعلية على الفيديو</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleTestSpeech}
                disabled={isTestingSpeech}
                className="h-7 text-[11px] px-2.5 rounded-lg border-blue-500/40 bg-blue-950/30 text-blue-300 hover:bg-blue-900/40 flex items-center gap-1 font-bold cursor-pointer"
              >
                <Volume2 className="w-3 h-3 text-blue-400" />
                <span>{isTestingSpeech ? 'جاري نطق البصمة...' : 'تجربة الصوت الحي 🔊'}</span>
              </Button>
            </div>

            {/* Video Player Canvas Mockup */}
            <div 
              ref={previewRef}
              onMouseDown={handlePreviewMouseDown}
              onMouseMove={handlePreviewMouseMove}
              onMouseUp={handlePreviewMouseUp}
              className={`relative aspect-video w-full rounded-3xl bg-[#090D16] border-2 border-[#1E293B] overflow-hidden shadow-2xl flex flex-col justify-between ${
                config.movementType === 'fixed' && config.fixedPosition === 'custom' ? 'cursor-move' : ''
              }`}
              style={{
                backgroundImage: 'radial-gradient(ellipse at center, #1e293b 0%, #090d16 100%)',
              }}
            >
              {/* Simulated Lecture Video Scene */}
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center select-none pointer-events-none opacity-40">
                <div className="w-16 h-16 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mb-3">
                  <Play className="w-8 h-8 text-white/50 ml-1" />
                </div>
                <h4 className="text-sm font-black text-white/80">المحاضرة الأولى: مقدمة في علوم التخصص</h4>
                <p className="text-[10px] text-white/40 mt-1">شاشة محاكاة حية لطريقة عرض العلامة المائية فوق مشغل الفيديو</p>
              </div>

              {/* The Actual Real Dynamic Watermark Component */}
              <DynamicWatermark
                config={config}
                previewStudent={{
                  name: 'أحمد محمود رضوان',
                  phone: '01099887766',
                  barcode: 'STD-2026-94',
                  university: config.showUniversity ? 'جامعة القاهرة (تلقائي من بروفايل الطالب)' : undefined,
                }}
              />

              {/* Simulated Video Player Controls bar at bottom */}
              <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/90 to-transparent p-3 pt-6 flex items-center justify-between pointer-events-none text-white/70 text-xs">
                <div className="flex items-center gap-2">
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span className="text-[10px] font-mono tabular-nums">14:20 / 45:00</span>
                </div>
                <div className="h-1 flex-1 mx-3 bg-white/20 rounded-full overflow-hidden">
                  <div className="w-1/3 h-full bg-[#3B82F6] rounded-full" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono">1080p HD</span>
                </div>
              </div>
            </div>

            {/* Hint Box */}
            <div className="p-3.5 rounded-2xl bg-[#131C2E] border border-[#1E293B] text-xs text-slate-300 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <Check className="w-4 h-4 text-amber-400" />
                <span>تطبيق تلقائي فوري 100%:</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                بمجرد الضغط على زر الحفظ، تُعتمد هذه الإعدادات تلقائياً كقالب رسمي لكافة الفيديوهات المنشورة. يرى كل طالب بياناته الشخصية الحقيقية (رقمه، كوده، واسمه وجامعته) لتأمين كامل ضد التسريب.
              </p>
            </div>

            {/* Quick Action Save Button */}
            <Button
              onClick={handleSaveWatermark}
              disabled={isSaving}
              className="w-full bg-[#2563EB] hover:bg-blue-700 !text-white font-black text-xs sm:text-sm h-12 rounded-2xl shadow-xl shadow-blue-600/25 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>نشر وتطبيق العلامة المائية الآن</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
