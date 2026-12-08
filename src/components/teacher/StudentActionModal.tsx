
'use client';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { LocalStudent, LocalTransaction } from '@/lib/types';
import { useTranslation } from 'react-i18next';
import { formatDistanceToNow } from 'date-fns';
import { useState, useMemo, useEffect } from 'react';
import { AlertCircle, CalendarCheck, DollarSign, HandCoins } from 'lucide-react';
import { Timestamp } from 'firebase/firestore';
import { Textarea } from '../ui/textarea';


interface StudentActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: LocalStudent | null;
  planName: string;
  onAttend: () => void;
  onAddPayment: (amount: number) => void;
  onToggleDebt: () => void;
  onSaveNote: (note: string) => void;
  localTransactions: LocalTransaction[];
}

export function StudentActionModal({
  isOpen,
  onClose,
  student,
  planName,
  onAttend,
  onAddPayment,
  onToggleDebt,
  onSaveNote,
  localTransactions,
}: StudentActionModalProps) {
  const { t } = useTranslation();
  const [paymentAmount, setPaymentAmount] = useState('');
  const [note, setNote] = useState('');

  const [loginCode, setLoginCode] = useState('');
  const [codeSaved, setCodeSaved] = useState(false);

  useEffect(() => {
    if (student) {
        setNote(student.notes || '');
        const existingCode = (student as any).loginCode || 
                            (student as any).reloginCode || 
                            (typeof window !== 'undefined' ? (localStorage.getItem('student_custom_relogin_code_' + student.barcodeId) || localStorage.getItem('student_custom_relogin_code_' + student.id) || '') : '');
        setLoginCode(existingCode || (student.barcodeId ? `PASS-${student.barcodeId.slice(-4)}` : '123456'));
        setCodeSaved(false);
    }
  }, [student]);

  const handleSaveLoginCode = () => {
    if (!student) return;
    const cleanCode = loginCode.trim().toUpperCase();
    if (typeof window !== 'undefined') {
        if (student.barcodeId) {
            localStorage.setItem('student_custom_relogin_code_' + student.barcodeId.trim().toLowerCase(), cleanCode);
            localStorage.setItem('student_custom_relogin_code_' + student.barcodeId, cleanCode);
        }
        localStorage.setItem('student_custom_relogin_code_' + student.id, cleanCode);
        localStorage.setItem('student_custom_relogin_code_general', cleanCode);
    }
    setCodeSaved(true);
    setTimeout(() => setCodeSaved(false), 3000);
  };

  const lastAttendedDate = useMemo(() => {
    if (!student?.lastAttendedAt) {
      return null;
    }
    const dateValue = student.lastAttendedAt as any;
    if (dateValue && typeof dateValue.toDate === 'function') {
      return dateValue.toDate();
    }
    try {
      const parsedDate = new Date(dateValue);
      if (!isNaN(parsedDate.getTime())) {
        return parsedDate;
      }
    } catch (e) {
      // Invalid date format
    }
    return null;
  }, [student?.lastAttendedAt]);

  const lastPaymentAmount = useMemo(() => {
    if (!student || !localTransactions || localTransactions.length === 0) {
        return null;
    }
    const studentTransactions = localTransactions
        .filter(tx => tx.studentId === student.id && tx.type === 'payment')
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    
    return studentTransactions.length > 0 ? studentTransactions[0].amount : null;
  }, [student, localTransactions]);

  if (!student) return null;

  const handlePayment = () => {
    const amount = parseFloat(paymentAmount);
    if (!isNaN(amount) && amount > 0) {
      onAddPayment(amount);
      setPaymentAmount('');
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="bg-white dark:bg-[#131C2E] border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white rounded-3xl">
        <DialogHeader>
          <DialogTitle>{student.name}</DialogTitle>
          <DialogDescription>
            {t('Plan')}: {planName}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="text-sm space-y-1 p-3 rounded-xl bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-[#1E293B]">
            <p><span className="font-semibold">{t('Phone')}:</span> {student.phone}</p>
            <p><span className="font-semibold">{t('Last Attendance')}:</span> {lastAttendedDate ? formatDistanceToNow(lastAttendedDate, { addSuffix: true }) : t('Never')}</p>
            {lastPaymentAmount !== null && (
                <p><span className="font-semibold">{t('Last Payment')}:</span> £{lastPaymentAmount.toFixed(2)}</p>
            )}
          </div>
          {student.isInDebt && (
            <div className="flex items-center gap-2 text-destructive p-2 rounded-md bg-destructive/10">
                <AlertCircle className="h-5 w-5" />
                <span className="font-semibold">{t('This student is marked as in debt.')}</span>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#1E293B]">
            <Label htmlFor="student-note">{t('Notes')}</Label>
            <Textarea
              id="student-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('Add a persistent note for this student...')}
              className="bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B]"
            />
            <Button size="sm" onClick={() => onSaveNote(note)} className="bg-[#2563EB] hover:bg-blue-700 text-white">{t('Save Note')}</Button>
          </div>
        </div>
        <DialogFooter className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Button onClick={onAttend} className="w-full h-16 text-lg sm:col-span-3 bg-[#2563EB] hover:bg-blue-700 text-white font-bold">
                <CalendarCheck className="mr-2"/>
                {t('Attend')}
            </Button>
            <div className="flex items-center gap-2 sm:col-span-2">
                <Label htmlFor="payment-amount" className="sr-only">Amount</Label>
                <Input
                    id="payment-amount"
                    type="number"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    placeholder={t("Amount (£)")}
                    className="h-12 text-lg bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B]"
                />
                <Button onClick={handlePayment} className="h-12 bg-[#2563EB] hover:bg-blue-700 text-white" disabled={!paymentAmount}>
                    <DollarSign />
                </Button>
            </div>
            <Button onClick={onToggleDebt} variant="secondary" className="w-full h-12 bg-amber-500/15 hover:bg-amber-500/25 text-[#D97706] dark:text-[#F59E0B] border border-amber-500/30">
                <HandCoins className="mr-2"/>
                {student.isInDebt ? t('Remove from Debt') : t('Add to Debt')}
            </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
