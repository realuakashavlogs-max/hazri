import React, { useEffect, useState } from 'react';
import { BadgeCheck, Save, Star, Users, Ban, ShieldOff } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';

type Account = { id: string; full_name: string | null; email: string; is_blocked?: boolean; is_active?: boolean; last_sign_in_at?: string | null };
type Recognition = { user_id: string; message: string; is_verified_active: boolean; is_message_active: boolean };
export const AdminUserRecognition: React.FC<{ accounts: Account[]; adminId?: string; onAccountDeleted?: () => void }> = ({ accounts, adminId, onAccountDeleted }) => {
  const [userId,setUserId]=useState('');
  const [message,setMessage]=useState('');
  const [verified,setVerified]=useState(false);
  const [messageActive,setMessageActive]=useState(true);
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState('');
  const [showVerified,setShowVerified]=useState(false);
  const [showInactive,setShowInactive]=useState(false);
  const [verifiedUsers,setVerifiedUsers]=useState<Recognition[]>([]);
  const [blockedIds,setBlockedIds]=useState<string[]>(accounts.filter(a=>a.is_blocked).map(a=>a.id));
  const [busyId,setBusyId]=useState('');
  const [inactiveBusyId,setInactiveBusyId]=useState('');
  useEffect(()=>{if(!userId||!supabase){setMessage('');setVerified(false);setMessageActive(true);return;}let live=true;setLoading(true);void supabase.from('admin_user_recognition').select('user_id,message,is_verified_active,is_message_active').eq('user_id',userId).maybeSingle().then(({data,error})=>{if(!live)return;if(error)setNotice(error.message);else{const row=data as Recognition|null;setMessage(row?.message||'');setVerified(Boolean(row?.is_verified_active));setMessageActive(row?.is_message_active??true);}setLoading(false);});return()=>{live=false;};},[userId]);
  const loadVerified=async()=>{if(!supabase)return;setBusyId('list');const {data,error}=await supabase.from('admin_user_recognition').select('user_id,message,is_verified_active,is_message_active').eq('is_verified_active',true).order('updated_at',{ascending:false});if(error)setNotice(error.message);else setVerifiedUsers((data||[]) as Recognition[]);setBusyId('');};
  const save=async()=>{if(!supabase||!userId)return;setSaving(true);setNotice('');const {error}=await supabase.from('admin_user_recognition').upsert({user_id:userId,message:message.trim(),is_verified_active:verified,is_message_active:messageActive,updated_by:adminId||null,updated_at:new Date().toISOString()},{onConflict:'user_id'});setNotice(error?error.message:'Saved successfully.');if(!error&&showVerified)await loadVerified();setSaving(false);};
  const revoke=async(id:string)=>{if(!supabase)return;setBusyId(id);const row=verifiedUsers.find(x=>x.user_id===id);const {error}=await supabase.from('admin_user_recognition').upsert({user_id:id,message:row?.message||'',is_verified_active:false,is_message_active:true,updated_by:adminId||null,updated_at:new Date().toISOString()},{onConflict:'user_id'});setNotice(error?error.message:'Verified status removed.');if(!error)await loadVerified();setBusyId('');};
  const deleteAccount=async(id:string)=>{
    const account=accounts.find(a=>a.id===id);
    if(!account||!supabase)return;
    const label=account.full_name||account.email;
    if(!window.confirm(`کیا آپ واقعی ${label} کا اکاؤنٹ اور اس کا تمام متعلقہ ڈیٹا مستقل طور پر حذف کرنا چاہتے ہیں؟ یہ عمل واپس نہیں ہو سکتا۔`))return;
    setInactiveBusyId(id);setNotice('');
    const {data,error}=await supabase.functions.invoke('admin-delete-user',{body:{user_id:id}});
    if(error||data?.error)setNotice(error?.message||data?.error||'Account deletion failed.');
    else{setNotice('User account and its app data permanently deleted.');setVerifiedUsers(old=>old.filter(v=>v.user_id!==id));onAccountDeleted?.();}
    setInactiveBusyId('');
  };
  const block=async(id:string)=>{if(!supabase)return;const next=!blockedIds.includes(id);if(!window.confirm(next?'اس صارف کی رسائی بند کر دیں؟':'اس صارف کی رسائی بحال کر دیں؟'))return;setBusyId(id);const {error}=await supabase.from('profiles').update({is_blocked:next}).eq('id',id);setNotice(error?error.message:(next?'User access disabled.':'User access restored.'));if(!error)setBlockedIds(old=>next?[...old,id]:old.filter(x=>x!==id));setBusyId('');};
  const verifiedAccounts=verifiedUsers.map(v=>({...v,account:accounts.find(a=>a.id===v.user_id)})).filter(x=>x.account);
  return <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-sm p-4 space-y-3">
    <div className="flex flex-wrap items-center gap-2"><Star className="w-5 h-5 text-amber-500"/><div className="flex-1"><h2 className="font-extrabold text-lg">User Verification & Recognition</h2><p className="text-xs text-[var(--color-muted)]">Verify accounts, send a message, and manage access.</p></div><button type="button" onClick={()=>{setShowVerified(v=>!v);if(!showVerified)void loadVerified();}} className="inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 text-primary px-3 py-2 text-sm font-bold"><Users className="w-4 h-4"/>Verified Users</button></div>
    {showVerified&&<div className="rounded-xl border border-[var(--color-border)] p-3 space-y-2"><h3 className="font-bold">Verified Users ({verifiedAccounts.length})</h3>{busyId==='list'?<p className="text-sm">Loading…</p>:verifiedAccounts.map(({user_id,message,account})=><div key={user_id} className="flex flex-col sm:flex-row sm:items-center gap-2 border-t border-[var(--color-border)] pt-2"><div className="min-w-0 flex-1"><p className="font-bold text-sm">{account!.full_name||'Unnamed user'}</p><p className="text-xs text-[var(--color-muted)]">{account!.email}</p>{message&&<p className="text-xs mt-1">{message}</p>}</div><button type="button" disabled={busyId===user_id} onClick={()=>void revoke(user_id)} className="rounded-lg border px-3 py-2 text-xs font-bold"><ShieldOff className="inline w-3.5 h-3.5 mr-1"/>Remove Blue Tick</button><button type="button" disabled={busyId===user_id} onClick={()=>void block(user_id)} className="rounded-lg border border-red-300 text-red-600 px-3 py-2 text-xs font-bold"><Ban className="inline w-3.5 h-3.5 mr-1"/>{blockedIds.includes(user_id)?'Restore Access':'Disable User'}</button></div>)}{!verifiedAccounts.length&&<p className="text-sm text-[var(--color-muted)]">No verified users yet.</p>}</div>}
    <button type="button" onClick={()=>setShowInactive(v=>!v)} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"><Users className="w-4 h-4"/>Inactive Users ({accounts.filter(a=>a.is_active===false||a.is_blocked).length})</button>
    {showInactive&&<div className="rounded-xl border border-[var(--color-border)] p-3 space-y-2"><h3 className="font-bold">Inactive Users</h3>{accounts.filter(a=>a.is_active===false||a.is_blocked).map(a=><div key={a.id} className="flex flex-col sm:flex-row sm:items-center gap-2 border-t border-[var(--color-border)] pt-2"><div className="min-w-0 flex-1"><p className="font-bold text-sm">{a.full_name||'Unnamed user'}</p><p className="text-xs text-[var(--color-muted)]">{a.email}</p><p className="text-xs text-[var(--color-muted)]">{a.is_blocked?'Access disabled':'Inactive account'}</p></div><button type="button" disabled={inactiveBusyId===a.id} onClick={()=>void deleteAccount(a.id)} className="rounded-lg border border-red-300 text-red-600 px-3 py-2 text-xs font-bold disabled:opacity-50">{inactiveBusyId===a.id?'Deleting…':'Delete Account Permanently'}</button></div>)}{!accounts.some(a=>a.is_active===false||a.is_blocked)&&<p className="text-sm text-[var(--color-muted)]">No inactive users.</p>}</div>}
    <label className="block text-sm font-semibold">Select user<select value={userId} onChange={e=>setUserId(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3"><option value="">Choose an account…</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.full_name||'Unnamed'} · {a.email}</option>)}</select></label>
    {userId&&<div className="space-y-3">{loading?<p className="text-sm text-[var(--color-muted)]">Loading…</p>:<><label className="block text-sm font-semibold">Personal message<textarea dir="auto" rows={3} maxLength={1000} value={message} onChange={e=>setMessage(e.target.value)} placeholder="آپ کی باقاعدگی اور محنت قابلِ تعریف ہے…" className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3"/></label><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/><BadgeCheck className="w-5 h-5 text-blue-500"/>Verified Active User badge</label><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={messageActive} onChange={e=>setMessageActive(e.target.checked)}/>Show message when user opens Hazri</label><button type="button" onClick={()=>void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-3 text-white font-bold disabled:opacity-60"><Save className="w-4 h-4"/>{saving?'Saving…':'Save recognition'}</button></>}</div>}
    {notice&&<p role="status" className="text-sm text-[var(--color-muted)]">{notice}</p>}
  </section>;
};
