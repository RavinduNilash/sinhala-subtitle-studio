import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  type Firestore,
} from 'firebase/firestore';
import type { VideoProject } from '@/types/caption';

// ─── Guarded Firebase Init ──────────────────────────────────────────
let app: FirebaseApp | null = null;
let db: Firestore | null = null;

function getDb(): Firestore | null {
  if (db) return db;

  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  if (!apiKey || !projectId) {
    console.warn(
      '[firebase] NEXT_PUBLIC_FIREBASE_API_KEY or NEXT_PUBLIC_FIREBASE_PROJECT_ID not set — Firebase disabled.'
    );
    return null;
  }

  if (getApps().length === 0) {
    app = initializeApp({
      apiKey,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
      projectId,
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
      messagingSenderId:
        process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
    });
  } else {
    app = getApps()[0];
  }

  db = getFirestore(app);
  return db;
}

/** Save project to Firestore (strips blob: URLs) */
export async function saveProjectToFirestore(
  project: VideoProject
): Promise<boolean> {
  const firestore = getDb();
  if (!firestore) return false;

  const sanitized: VideoProject = {
    ...project,
    videoUrl: project.videoUrl.startsWith('blob:') ? '' : project.videoUrl,
  };

  try {
    await setDoc(doc(firestore, 'projects', project.id), sanitized);
    return true;
  } catch (err) {
    console.error('[firebase] Save failed:', err);
    return false;
  }
}

/** Load project from Firestore */
export async function loadProjectFromFirestore(
  projectId: string
): Promise<VideoProject | null> {
  const firestore = getDb();
  if (!firestore) return null;

  try {
    const snap = await getDoc(doc(firestore, 'projects', projectId));
    if (!snap.exists()) return null;
    return snap.data() as VideoProject;
  } catch (err) {
    console.error('[firebase] Load failed:', err);
    return null;
  }
}
