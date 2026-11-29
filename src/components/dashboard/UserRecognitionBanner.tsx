import React, { useEffect, useState } from 'react';
import { BadgeCheck, Heart, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../contexts/AuthContext';

type Recognition = { message: string; is_verified_active: boolean; is_message_active: boolean };
export const UserRecognitionBanner: React.FC = () => {
  const { user } = useAuth();
  const [recognition, setRecognition] = useState<Recognition | null>(null);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => { if (!supabase || !user?.id) return; let live = true; void supabase.from('admin_user_recognition').select('message,is_verified_active,is_message_active').eq('user_id', user.id).maybeSingle().then(({data}) => { if (live) setRecognition(data as Recognition | null); }); return () => { live = false; }; }, [user?.id]);
  useEffect(() => {
    if (!user?.id || !recognition) return;
    const notificationKey = `hazri-recognition-dismissed:${user.id}`;
    const contentKey = JSON.stringify({ message: recognition.message, verified: recognition.is_verified_active, active: recognition.is_message_active });
    setDismissed(window.localStorage.getItem(notificationKey) === contentKey);
  }, [user?.id, recognition]);
  if (!recognition || dismissed || (!recognition.is_verified_active && !(recognition.is_message_active && recognition.message.trim()))) return null;
  return <section role="status" className="relative rounded-2xl border border-amber-300/70 bg-gradient-to-r from-amber-50 to-sky-50 dark:from-amber-950/30 dark:to-sky-950/30 p-4 sm:p-5 shadow-sm">
    <button type="button" aria-label="Close message" onClick={()=>{ setDismissed(true); if(user?.id&&recognition){ const key = `hazri-recognition-dismissed:${user.id}`; window.localStorage.setItem(key, JSON.stringify({ message: recognition.message, verified: recognition.is_verified_active, active: recognition.is_message_active })); } }} className="absolute top-3 right-3 rounded-lg p-1 text-[var(--color-muted)]"><X className="w-4 h-4"/></button>
    {recognition.is_verified_active && <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 text-blue-800 px-3 py-1 text-xs font-extrabold"><BadgeCheck className="w-4 h-4"/> Verified Active User</div>}
    {recognition.is_message_active && recognition.message.trim() && <div className="mt-2 pr-6"><h2 className="font-extrabold text-lg text-[var(--color-text)]">🌟 A message from Hazri Admin</h2><p dir="auto" className="mt-1 text-sm leading-7 text-[var(--color-text)] whitespace-pre-wrap">{recognition.message}</p><p className="mt-2 text-xs text-[var(--color-muted)] inline-flex items-center gap-1"><Heart className="w-3.5 h-3.5"/> Hazri Admin Team</p></div>}
  </section>;
};
