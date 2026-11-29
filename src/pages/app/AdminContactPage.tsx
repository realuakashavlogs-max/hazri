import React, { useEffect, useMemo, useState } from 'react';
import { MessageCircle, Send, RefreshCw, UserRound } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabaseClient';

type SupportMessage = { id: string; user_id: string; sender_id: string; sender_role: 'user'|'admin'; message: string; created_at: string; read_at: string|null };
type Contact = { id: string; full_name: string|null; email: string };
export const AdminContactPage: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const [messages,setMessages] = useState<SupportMessage[]>([]);
  const [contacts,setContacts] = useState<Contact[]>([]);
  const [selected,setSelected] = useState('');
  const [draft,setDraft] = useState('');
  const [loading,setLoading] = useState(true);
  const [sending,setSending] = useState(false);
  const [error,setError] = useState('');
  const load = async () => {
    if (!supabase || !user) return;
    setLoading(true); setError('');
    const {data,error:queryError}=await supabase.from('admin_support_messages').select('id,user_id,sender_id,sender_role,message,created_at,read_at').order('created_at',{ascending:true});
    if(queryError){setError(queryError.message);setLoading(false);return;}
    const rows=(data||[]) as SupportMessage[];
    setMessages(rows);
    if(isAdmin){
      const {data:profiles,error:profileError}=await supabase.from('profiles').select('id,full_name,email').order('full_name');
      if(profileError)setError(profileError.message);
      const people=(profiles||[]) as Contact[];
      setContacts(people);
      if(!selected&&people.length)setSelected(people[0].id);
    }
    setLoading(false);
  };
  useEffect(()=>{void load();},[user?.id,isAdmin]);
  const activeUserId=isAdmin?selected:(user?.id||'');
  const thread=useMemo(()=>messages.filter(m=>m.user_id===activeUserId),[messages,activeUserId]);
  const send=async()=>{
    const body=draft.trim(); if(!supabase||!user||!activeUserId||!body)return;
    setSending(true);setError('');
    const {error:insertError}=await supabase.from('admin_support_messages').insert({user_id:activeUserId,sender_id:user.id,sender_role:isAdmin?'admin':'user',message:body});
    if(insertError)setError(insertError.message);else{setDraft('');await load();}
    setSending(false);
  };
  return <div className="max-w-5xl mx-auto space-y-4">
    <header className="flex items-center gap-3"><div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center"><MessageCircle/></div><div><h1 className="text-2xl font-extrabold">{isAdmin?'User Feedback & Admin Inbox':'ایڈمن سے رابطہ'}</h1><p className="text-sm text-[var(--color-muted)]">{isAdmin?'Read user suggestions and issues, then reply in the same conversation.':'اپنی رائے، شکایت یا مسئلہ ایڈمن کو بھیجیں اور اسی جگہ جواب پائیں۔'}</p></div><button onClick={()=>void load()} className="ml-auto rounded-xl border p-2"><RefreshCw className="w-4 h-4"/></button></header>
    {error&&<p role="alert" className="rounded-xl bg-red-50 text-red-700 p-3 text-sm">{error}</p>}
    <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-3">
      {isAdmin&&<aside className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2 space-y-1"><h2 className="p-2 font-bold">Users</h2>{contacts.map(c=><button key={c.id} onClick={()=>setSelected(c.id)} className={`w-full text-left p-3 rounded-xl ${selected===c.id?'bg-primary/10 text-primary':'hover:bg-[var(--color-bg)]'}`}><span className="block font-bold text-sm">{c.full_name||'Unnamed user'}</span><span className="block text-xs opacity-70 break-all">{c.email}</span></button>)}{!loading&&!contacts.length&&<p className="p-3 text-sm text-[var(--color-muted)]">ابھی کوئی پیغام نہیں آیا۔</p>}</aside>}
      <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] min-h-[480px] flex flex-col">
        <div className="p-4 border-b border-[var(--color-border)] font-bold">{isAdmin?(contacts.find(c=>c.id===selected)?.full_name||'Select a user'):'ایڈمن کے ساتھ گفتگو'}</div>
        <div className="flex-1 p-4 space-y-3 max-h-[55vh] overflow-y-auto">{loading?<p className="text-sm text-[var(--color-muted)]">Loading…</p>:thread.map(m=><div key={m.id} className={`flex ${m.sender_role===(isAdmin?'admin':'user')?'justify-end':'justify-start'}`}><div className={`max-w-[85%] rounded-2xl px-4 py-3 ${m.sender_role===(isAdmin?'admin':'user')?'bg-primary text-white':'bg-[var(--color-bg)]'}`}><p className="text-sm whitespace-pre-wrap break-words">{m.message}</p><p className="text-[10px] opacity-70 mt-1">{new Date(m.created_at).toLocaleString()}</p></div></div>)}{!loading&&!thread.length&&<div className="text-center py-16 text-sm text-[var(--color-muted)]"><UserRound className="mx-auto mb-2"/>اپنا پیغام یہاں لکھیں۔</div>}</div>
        <div className="p-3 border-t border-[var(--color-border)] flex gap-2"><textarea value={draft} onChange={e=>setDraft(e.target.value)} rows={2} maxLength={5000} placeholder={isAdmin?'Write a reply…':'اپنی رائے یا مسئلہ یہاں لکھیں…'} className="flex-1 min-w-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-sm"/><button disabled={sending||!draft.trim()||!activeUserId} onClick={()=>void send()} className="self-end rounded-xl bg-primary text-white px-4 py-3 disabled:opacity-50"><Send className="w-4 h-4"/></button></div>
      </section>
    </div>
  </div>;
};
