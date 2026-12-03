import { FormEvent, useEffect, useState } from 'react';
import { Play, Plus, Save, Trash2 } from 'lucide-react';
import { supabase } from './lib/supabase';
import { card, input } from './AssessmentStaff';

type Video = { fileId: string; title: string };
type NewVideo = { url: string; title: string };

async function request(videos?: (Video | NewVideo)[]): Promise<Video[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) throw new Error('Please sign in again.');
  const response = await fetch('/api/ca-state?scope=video', {
    method: videos ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${session.session.access_token}`, ...(videos ? { 'Content-Type': 'application/json' } : {}) },
    ...(videos ? { body: JSON.stringify({ payload: { videos } }) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Unable to load the videos.');
  // Before there was a list, the row held a single { fileId, title }.
  const payload = result.payload;
  return payload?.videos || (payload?.fileId ? [{ fileId: payload.fileId, title: payload.title || '' }] : []);
}

// Training videos from Google Drive, shown inside the portal. The links are stored in Supabase and
// only sent to signed-in accounts; System Admin adds, renames or removes them here.
export default function CaVideo({ canEdit, title = 'Training Video' }: { canEdit: boolean; title?: string }) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [rename, setRename] = useState('');
  const [removing, setRemoving] = useState(false);
  const [saving, setSaving] = useState(false);

  const video = videos?.[selected];
  const label = (item: Video, index: number) => item.title || `${title} ${index + 1}`;

  const show = (list: Video[], index: number) => { setVideos(list); setSelected(index); setRename(list[index]?.title || ''); setRemoving(false); };

  useEffect(() => { request().then((list) => show(list, 0)).catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load the videos.')); }, []);

  const save = async (next: (Video | NewVideo)[], index: number, done?: () => void) => {
    setSaving(true); setError('');
    try { show(await request(next), index); done?.(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to save.'); }
    finally { setSaving(false); }
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (videos) save([...videos, { url: link.trim(), title: name }], videos.length, () => { setLink(''); setName(''); });
  };

  const saveName = (event: FormEvent) => {
    event.preventDefault();
    if (videos) save(videos.map((item, index) => index === selected ? { ...item, title: rename } : item), selected);
  };

  return <div className="mx-auto max-w-4xl">
    <section className={card}>
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Play className="h-5 w-5 text-[#0b587b]" />{video ? label(video, selected) : title}</h2>
      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {!videos ? !error && <p className="mt-3 text-sm text-slate-500">Loading…</p>
        : video
          // No sandbox attribute: it stops Drive's player from loading the video.
          ? <div className="mt-4 aspect-video overflow-hidden rounded-2xl bg-slate-900"><iframe key={video.fileId} title={label(video, selected)} src={`https://drive.google.com/file/d/${video.fileId}/preview`} referrerPolicy="no-referrer" allow="fullscreen" allowFullScreen className="h-full w-full border-0" /></div>
          : <p className="mt-3 text-sm text-slate-500">No video has been added yet.</p>}
    </section>
    {videos && videos.length > 1 && <section className={`mt-4 ${card}`}>
      <h3 className="text-sm font-semibold">All videos ({videos.length})</h3>
      <div className="mt-3 grid gap-2">
        {videos.map((item, index) => <button key={item.fileId} type="button" aria-current={index === selected} onClick={() => show(videos, index)}
          className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium ${index === selected ? 'border-[#0b587b] bg-sky-50 text-[#0b587b]' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
          <Play className="h-4 w-4 shrink-0" />{label(item, index)}
        </button>)}
      </div>
    </section>}
    {canEdit && videos && video && <form onSubmit={saveName} className={`mt-4 ${card}`}>
      <h3 className="text-sm font-semibold">This video (System Admin)</h3>
      <input value={rename} onChange={(event) => setRename(event.target.value)} placeholder="Title" maxLength={120} className={`mt-3 ${input}`} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button disabled={saving || rename === video.title} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"><Save className="h-4 w-4" />Save title</button>
        <button type="button" disabled={saving} onClick={() => removing ? save(videos.filter((_, index) => index !== selected), 0) : setRemoving(true)} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 disabled:opacity-40"><Trash2 className="h-4 w-4" />{removing ? 'Tap again to remove' : 'Remove from list'}</button>
      </div>
    </form>}
    {canEdit && videos && <form onSubmit={add} className={`mt-4 ${card}`}>
      <h3 className="text-sm font-semibold">Add a video (System Admin)</h3>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Title" maxLength={120} className={input} />
        <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Google Drive link (drive.google.com/file/d/…)" className={input} />
      </div>
      <button disabled={saving || !link.trim() || !name.trim()} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"><Plus className="h-4 w-4" />{saving ? 'Saving…' : 'Add video'}</button>
    </form>}
  </div>;
}
