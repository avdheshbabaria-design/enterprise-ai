import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut, User } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer, setDoc, getDoc, collection, query, where, getDocs, orderBy, limit, addDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { getStorage, ref, uploadString, getDownloadURL, uploadBytesResumable, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import { useState, useEffect } from 'react';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const storage = getStorage(app);

// Verify connection
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();

// Auth hooks
export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (usr) => {
      setUser(usr);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const login = async () => {
    const provider = new GoogleAuthProvider();
    try {
      const result = await signInWithPopup(auth, provider);
      
      // Bootstrap user credits if first login
      const userDocRef = doc(db, 'users', result.user.uid);
      const userDoc = await getDoc(userDocRef);
      if (!userDoc.exists()) {
        await setDoc(userDocRef, {
          balance: 2500,
          createdAt: Date.now(),
          updatedAt: Date.now()
        });
      }
    } catch (error) {
      console.error("Login failed", error);
    }
  };

  const logout = () => signOut(auth);

  return { user, loading, login, logout };
}

// Error Handler
export function handleFirestoreError(error: any, operationType: 'create' | 'update' | 'delete' | 'list' | 'get' | 'write', path: string | null) {
  if (error && error.code === 'permission-denied') {
    const authState = auth.currentUser;
    const errorInfo: any = {
      error: error.message,
      operationType,
      path,
      authInfo: authState ? {
        userId: authState.uid,
        email: authState.email,
        emailVerified: authState.emailVerified,
        isAnonymous: authState.isAnonymous,
        providerInfo: authState.providerData
      } : null
    };
    throw new Error(JSON.stringify(errorInfo));
  }
  throw error;
}

export async function uploadAssetToStorage(userId: string, assetId: string, data: string, type: 'image' | 'video' | 'audio' | 'doc') {
  if (!userId) throw new Error("No user ID provided for upload");
  
  // Try to determine a more accurate extension for audio if it's base64
  let ext = type === 'image' ? 'png' : type === 'video' ? 'mp4' : type === 'audio' ? 'mp3' : 'md';
  if (type === 'audio' && data.startsWith('data:audio/wav')) {
    ext = 'wav';
  }

  const storageRef = ref(storage, `users/${userId}/assets/${assetId}.${ext}`);
  
  let downloadUrl = data;

  try {
    if (data.startsWith('data:')) {
      // It's a base64 data URL
      const snapshot = await uploadString(storageRef, data, 'data_url');
      downloadUrl = await getDownloadURL(snapshot.ref);
    } else if (data.startsWith('http') || data.startsWith('blob:')) {
      // Fetch the file and upload
      // For remote assets (like Veo videos or external images), we MUST route through the proxy to bypass CORS
      const targetUrl = data.includes('/api/proxy') || data.startsWith('blob:') ? data : `/api/proxy?url=${encodeURIComponent(data)}`;
      
      const response = await fetch(targetUrl);
      if (!response.ok) {
        throw new Error(`Failed to fetch media through proxy: ${response.statusText}`);
      }
      
      const blob = await response.blob();
      const snapshot = await uploadBytes(storageRef, blob);
      downloadUrl = await getDownloadURL(snapshot.ref);
    } else {
      // Raw string (e.g., markdown)
      const blob = new Blob([data], { type: type === 'doc' ? 'text/markdown' : 'text/plain' });
      const snapshot = await uploadBytes(storageRef, blob);
      downloadUrl = await getDownloadURL(snapshot.ref);
    }
  } catch (error) {
    console.error("Storage upload failed: ", error);
    // If it fails, fallback to keeping the raw data (Base64/URL) so the app doesn't break
  }

  return downloadUrl;
}
