import React, { useEffect, useState } from 'react';
import { BadgeCheck, Save, Star } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';

type Account = { id: string; full_name: string | null; email: string };
type Recognition = { user_id: string; message: string; is_verified_active: boolean; is_message_active: boolean };

export const AdminUserRecognition: React.FC<{ accounts: Account[]; adminId?: string }> = ({ accounts, adminId }) => {
  const [userId, setUserId] = useState('');
  const [message, setMessage] = useState('');
  const [verified, setVerified] = useState(false);
  const [messageActive, setMessageActive] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => { if (!userId || !supabase) { setMessage(''); setVerified(false); setMessageActive(true); return; } let live = true; setLoading(true); void supabase.from('admin_user_recognition').select('user_id,message,is_verified_active,is_message_active').eq('user_id', userId).maybeSingle().then(({data,error}) => { if (!live) return; if (error) setNotice(error.message); else { const row = data as Recognition | null; setMessage(row?.message || ''); setVerified(Boolean(row?.is_verified_active)); setMessageActive(row?.is_message_active ?? true); } setLoading(false); }); return () => { live = false; }; }, [userId]);
  const save = async () => { if (!supabase || !userId) return; setSaving(true); setNotice(''); const { error } = await supabase.from('admin_user_recognition').upsert({ user_id: userId, message: message.trim(), is_verified_active: verified, is_message_active: messageActive, updated_by: adminId || null, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }); setNotice(error ? error.message : 'Saved successfully.'); setSaving(false); };
  return <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-sm p-4 space-y-3">
    <div className="flex items-center gap-2"><Star className="w-5 h-5 text-amber-500"/><div><h2 className="font-extrabold text-lg">Active User Recognition</h2><p className="text-xs text-[var(--color-muted)]">Send a personal welcome message and verified badge to a selected account.</p></div></div>
    <label className="block text-sm font-semibold">Select user<select value={userId} onChange={e=>setUserId(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3"><option value="">Choose an account…</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.full_name || 'Unnamed'} · {a.email}</option>)}</select></label>
    {userId && <div className="space-y-3">
      {loading ? <p className="text-sm text-[var(--color-muted)]">Loading…</p> : <>
        <label className="block text-sm font-semibold">Personal message<textarea dir="auto" rows={3} maxLength={1000} value={message} onChange={e=>setMessage(e.target.value)} placeholder="آپ کی باقاعدگی اور محنت قابلِ تعریف ہے…" className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3"/></label>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> <BadgeCheck className="w-5 h-5 text-blue-500"/> Verified Active User badge</label>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={messageActive} onChange={e=>setMessageActive(e.target.checked)}/> Show message when user opens Hazri</label>
        <button type="button" onClick={()=>void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-3 text-white font-bold disabled:opacity-60"><Save className="w-4 h-4"/>{saving ? 'Saving…' : 'Save recognition'}</button>
      </>}
    </div>}
    {notice && <p role="status" className="text-sm text-[var(--color-muted)]">{notice}</p>}
  </section>;
};
