/** Gets finished runs from the phone to the server: right away, or as soon as there is internet. */
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';

import { getCurrentUser } from './authService';
import { isWithinCompetitiveWindow } from './competitiveRunService';
import { dropPendingRun, getPendingRuns, keepRun, toPendingRun, type PendingRun } from './pendingRuns';
import { checkAndAwardAchievements, updateUserStatsAfterRun } from './statsService';
import { supabase, watchSignedInUser, type Achievement, type CreateRunInput, type Run } from './supabase';
import { showSuccess } from './toast';

export interface UploadedRun {
  run: Run;
  newBadges: Achievement[];
}

/** 'offline' is worth another try soon. 'refused' would only get the same answer again. */
type UploadResult = UploadedRun | 'offline' | 'refused';

/** After this the runner no longer waits, but the upload goes on. */
export const UPLOAD_PATIENCE_MS = 10_000;
const RETRY_MS = 30_000;
const ALREADY_THERE = '23505';

const isTemporary = (status: number) => status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;

async function sendRun(pending: PendingRun): Promise<UploadResult> {
  const sent = await supabase.from('runs').insert(pending).select().single();
  // An earlier try may have arrived although its answer didn't.
  const { data, error, status } =
    sent.error?.code === ALREADY_THERE ? await supabase.from('runs').select().eq('id', pending.id).single() : sent;
  if (error) {
    console.warn('Run not uploaded yet:', error.message);
    return isTemporary(status) ? 'offline' : 'refused';
  }

  const run: Run = data;
  await dropPendingRun(run.id);
  const { stats } = await updateUserStatsAfterRun(run);
  return { run, newBadges: stats ? await checkAndAwardAchievements(run, stats) : [] };
}

const uploads = new Map<string, Promise<UploadResult>>();
/** Not tried again until the app restarts, but never thrown away. */
const refused = new Set<string>();

function upload(pending: PendingRun): Promise<UploadResult> {
  const ongoing = uploads.get(pending.id);
  if (ongoing) return ongoing;
  const started = sendRun(pending)
    .catch((error): UploadResult => {
      console.warn('Run not uploaded yet:', error);
      return 'offline';
    })
    .then((result) => {
      uploads.delete(pending.id);
      if (result === 'refused') refused.add(pending.id);
      return result;
    });
  uploads.set(pending.id, started);
  return started;
}

function announce(uploaded: UploadedRun[]): void {
  if (uploaded.length === 0) return;
  const badges = uploaded.flatMap(({ newBadges }) => newBadges.map(({ title }) => title));
  const canCompete = uploaded.some(({ run }) => isWithinCompetitiveWindow(run));
  showSuccess(
    uploaded.length === 1 ? 'Your run is uploaded' : `${uploaded.length} runs are uploaded`,
    [
      badges.length > 0 && `New ${badges.length === 1 ? 'badge' : 'badges'}: ${badges.join(', ')}.`,
      canCompete && 'Open it in your runs to make it competitive.',
    ]
      .filter(Boolean)
      .join(' ') || undefined,
  );
}

/** Saves a finished run. 'waiting' means it's safe on the phone and uploads by itself. Throws when it could be saved nowhere. */
export async function saveRun(input: CreateRunInput): Promise<UploadedRun | 'waiting'> {
  const user = await getCurrentUser();
  if (!user) throw new Error('Sign in and try again.');

  const pending = toPendingRun(user.id, input);
  const isKept = await keepRun(pending).then(
    () => true,
    (error) => {
      console.warn('Could not keep the run on the phone:', error);
      return false;
    },
  );
  const sending = upload(pending);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const patience = new Promise<'slow'>((resolve) => {
    timer = setTimeout(() => resolve('slow'), UPLOAD_PATIENCE_MS);
  });
  // With no copy on the phone, only the server's answer counts.
  const result = await (isKept ? Promise.race([sending, patience]) : sending);
  clearTimeout(timer);

  if (typeof result === 'object') return result;
  if (result === 'slow') void sending.then((late) => typeof late === 'object' && announce([late]));
  if (!isKept) throw new Error('Check your internet and try again.');
  return 'waiting';
}

let isUploading = false;

/** Sends every run that waits, oldest first, and stops at the first sign of no internet. */
export async function uploadPendingRuns(): Promise<void> {
  if (isUploading) return;
  isUploading = true;
  const uploaded: UploadedRun[] = [];
  try {
    const user = await getCurrentUser();
    const waiting = user ? await getPendingRuns(user.id) : [];
    for (const pending of waiting.reverse()) {
      if (uploads.has(pending.id) || refused.has(pending.id)) continue;
      const result = await upload(pending);
      if (result === 'offline') break;
      if (result !== 'refused') uploaded.push(result);
    }
  } catch (error) {
    console.warn('Could not upload the waiting runs:', error);
  } finally {
    isUploading = false;
    announce(uploaded);
  }
}

/** Keeps trying while the app is open. Returns a function that stops it. */
export function startUploadingRuns(): () => void {
  const tryNow = () => void uploadPendingRuns();
  // Also comes when the sign-in has just been renewed, which the server needs first.
  const stopWatchingUser = watchSignedInUser((userId) => userId && tryNow());
  const stopWatchingConnection = NetInfo.addEventListener(({ isConnected, isInternetReachable }) => {
    if (isConnected && isInternetReachable !== false) tryNow();
  });
  const appState = AppState.addEventListener('change', (state) => state === 'active' && tryNow());
  const timer = setInterval(tryNow, RETRY_MS);
  return () => {
    stopWatchingUser();
    stopWatchingConnection();
    appState.remove();
    clearInterval(timer);
  };
}
