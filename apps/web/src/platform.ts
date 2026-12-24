import { registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { reminderDays, reminderText } from '@wegmarke/core';
import { api, native } from './api.ts';
import { T } from './i18n.ts';
import type { State } from './local.ts';
import { encodeWav, toBase64 } from './wav.ts';

export const deviceId = (() => { let d = localStorage.getItem('device'); if (!d) localStorage.setItem('device', d = crypto.randomUUID()); return d; })();

interface Voice {
  listen(o: { onDevice: boolean }): Promise<{ text: string }>; stop(): Promise<void>;
  speak(o: { text: string }): Promise<void>; quiet(): Promise<void>; canListenOnDevice(): Promise<{ value: boolean }>;
}
const Voice = registerPlugin<Voice>('Voice');

export interface Dictation { stop(): void; text: Promise<string> }
/** Privat wird nur auf dem Gerät erkannt. Im Browser geht das nicht, deshalb ist Diktat dort gesperrt. */
export async function dictate(isPrivate: boolean): Promise<Dictation> {
  if (native) {
    if (isPrivate && !(await Voice.canListenOnDevice()).value) throw new Error(T('Dieses Gerät kann Sprache nicht ohne Internet erkennen. Private Einträge bitte tippen.'));
    return { text: Voice.listen({ onDevice: isPrivate }).then(r => r.text), stop: () => void Voice.stop() };
  }
  if (isPrivate) throw new Error(T('Private Einträge lassen sich im Browser nicht diktieren, weil die Aufnahme sonst an die KI ginge.'));
  if (!navigator.mediaDevices) throw new Error(T('Das Mikrofon ist nur über eine sichere Verbindung (HTTPS) verfügbar.'));
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error(T('Das Mikrofon ist nicht freigegeben.')); });
  const rec = new MediaRecorder(stream), chunks: Blob[] = [];
  rec.ondataavailable = e => chunks.push(e.data);
  const limit = setTimeout(() => rec.state === 'recording' && rec.stop(), 4 * 60_000);
  const text = new Promise<string>((ok, no) => { rec.onstop = async () => {
    clearTimeout(limit); stream.getTracks().forEach(t => t.stop());
    try {
      const ctx = new OfflineAudioContext(1, 1, 16000), audio = await ctx.decodeAudioData(await new Blob(chunks).arrayBuffer());
      const mono = audio.getChannelData(0);
      ok((await api<{ text: string }>('POST', '/transcribe', { wav: toBase64(encodeWav(mono, audio.sampleRate)) })).text);
    } catch (e) { no(e); }
  }; });
  rec.start();
  return { text, stop: () => rec.state === 'recording' && rec.stop() };
}

export function speak(text: string) {
  const plain = text.replace(/[*_`#]/g, '');
  if (native) return void Voice.speak({ text: plain }).catch(() => {});
  if (speechSynthesis.speaking) return speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(plain); u.lang = 'de-DE'; speechSynthesis.speak(u);
}

export async function saveFile(name: string, content: string, type: string) {
  if (native) {
    const { uri } = await Filesystem.writeFile({ path: name, data: toBase64(new TextEncoder().encode(content)), directory: Directory.Cache });
    return void await Share.share({ title: name, files: [uri] }).catch(() => {});
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export async function enableReminders(s: State): Promise<'android' | 'web'> {
  if (native) {
    if ((await LocalNotifications.requestPermissions()).display !== 'granted') throw new Error(T('Benachrichtigungen sind in den Android-Einstellungen ausgeschaltet.'));
    return 'android';
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !s.features.pushKey) throw new Error(T('Dieser Browser unterstützt keine Erinnerungen. Sie brauchen eine sichere Verbindung (HTTPS).'));
  if (await Notification.requestPermission() !== 'granted') throw new Error(T('Benachrichtigungen sind im Browser nicht erlaubt.'));
  const reg = await navigator.serviceWorker.ready;
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: s.features.pushKey }).catch(() => { throw new Error(T('Der Browser konnte die Erinnerungen nicht einrichten.')); });
  const { endpoint, keys } = sub.toJSON();
  await api('PUT', '/push', { endpoint, keys });
  return 'web';
}

/** Plant auf Android alle Erinnerungen neu, gerechnet ab heute. Text ohne Tagebuchinhalte. */
export async function planReminders(s: State) {
  if (!native) return;
  await LocalNotifications.cancel({ notifications: [1, 2, 3, 4, 5, 6].map(id => ({ id })) }).catch(() => {});
  const { reminderKind, reminderDevice, reminderTime, tone, maxReviews } = s.user.settings, goals = s.goals.filter(g => !g.archived);
  if (reminderKind !== 'android' || reminderDevice !== deviceId || !goals.length) return;
  const days = reminderDays(s.today, [...new Set(goals.flatMap(g => g.weekdays))]);
  await LocalNotifications.schedule({ notifications: days.map((d, i) => ({ id: i + 1, ...reminderText(tone, i, { goal: goals[0]!.title, due: Math.min(maxReviews, s.items.filter(x => x.due && x.due <= d).length) }), schedule: { at: new Date(`${d}T${reminderTime}:00`), allowWhileIdle: true } })) }).catch(() => {});
}
