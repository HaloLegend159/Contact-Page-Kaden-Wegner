// SkyGuard portal — thin wrapper around Firebase so the admin and report pages share one setup.
import { firebaseConfig, SITE_URL } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut as fbSignOut, sendPasswordResetEmail, setPersistence, browserLocalPersistence }
  from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocs, setDoc, deleteDoc, collection, onSnapshot, writeBatch }
  from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getStorage, ref, uploadBytesResumable, getDownloadURL, deleteObject, updateMetadata }
  from "https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js";

export const fbApp = () => app;
export const configured = !String(firebaseConfig.apiKey || "").startsWith("PASTE");
export { SITE_URL };
let app, auth, db, st;
if (configured) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app); db = getFirestore(app); st = getStorage(app);
  setPersistence(auth, browserLocalPersistence).catch(() => {});
}
/* Firestore can't store a list inside a list (like the corners of each roof highlight), so those are wrapped on the way in and unwrapped on the way out */
const wrapArr = v => Array.isArray(v) ? v.map(x => Array.isArray(x) ? { __list: wrapArr(x) } : wrapArr(x)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrapArr(x)])) : v;
const unwrap = v => Array.isArray(v) ? v.map(unwrap) : v && typeof v === "object" ? (Array.isArray(v.__list) && Object.keys(v).length === 1 ? unwrap(v.__list) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrap(x)]))) : v;
const clean = o => wrapArr(JSON.parse(JSON.stringify(o ?? null))); // drops undefined, which Firestore rejects

/* auth */
export const onUser = cb => configured ? onAuthStateChanged(auth, cb) : (cb(null), () => {});
export const signIn = (email, pw) => signInWithEmailAndPassword(auth, email, pw);
export const signOut = () => fbSignOut(auth);
export const resetPassword = email => sendPasswordResetEmail(auth, email);

/* firestore */
const dref = path => doc(db, ...path.split("/"));
export async function getOne(path) { const s = await getDoc(dref(path)); return s.exists() ? unwrap(s.data()) : null; }
export const put = (path, data) => setDoc(dref(path), clean(data));
export async function getAll(path) { const s = await getDocs(collection(db, ...path.split("/"))); return s.docs.map(d => unwrap(d.data())); }
export const merge = (path, data) => setDoc(dref(path), clean(data), { merge: true });
export const remove = path => deleteDoc(dref(path));
export function watch(path, cb, onErr) {
  return onSnapshot(collection(db, ...path.split("/")),
    snap => cb(snap.docs.map(d => unwrap(d.data())), snap.metadata.fromCache), onErr);
}
export async function putMany(items) { // [{path,data}] in chunks of 400
  for (let i = 0; i < items.length; i += 400) {
    const b = writeBatch(db);
    for (const it of items.slice(i, i + 400)) it.data === null ? b.delete(dref(it.path)) : b.set(dref(it.path), clean(it.data));
    await b.commit();
  }
}

/* storage */
/* "attachment" makes a plain link save the file under its real name instead of opening it */
export const attachment = name => { const n = String(name || "file").replace(/[\r\n"]/g, ""); return `attachment; filename="${n.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(n)}`; };
export function upload(path, blob, contentType, onProgress, ctl, extra) {
  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(ref(st, path), blob, { contentType: contentType || blob.type || "application/octet-stream", cacheControl: "public,max-age=31536000", ...(extra || {}) });
    if (ctl) ctl.cancel = () => task.cancel();
    task.on("state_changed", s => onProgress && onProgress(s.bytesTransferred / (s.totalBytes || 1)), reject,
      async () => resolve(await getDownloadURL(task.snapshot.ref)));
  });
}
export const setMeta = (path, meta) => updateMetadata(ref(st, path), meta);
export const removeFile = path => deleteObject(ref(st, path)).catch(e => { if (e?.code !== "storage/object-not-found") throw e; });
