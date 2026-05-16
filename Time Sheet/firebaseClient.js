import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAnalytics, isSupported } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-analytics.js";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import {
  getStorage,
  ref,
  uploadString
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyDbYfrCo2i_2u9gUgW807p5co6CLiEwq-c",
  authDomain: "timesheet-54210.firebaseapp.com",
  projectId: "timesheet-54210",
  storageBucket: "timesheet-54210.firebasestorage.app",
  messagingSenderId: "235149617312",
  appId: "1:235149617312:web:29857e0e497fab2ea4c1c5",
  measurementId: "G-PKX2XW0QKZ"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
const provider = new GoogleAuthProvider();
const authorizedEmails = new Set(["slw9997@yahoo.com"]);

isSupported().then((supported) => {
  if (supported) {
    getAnalytics(app);
  }
}).catch(() => {});

function sheetDoc(uid) {
  return doc(db, "users", uid, "appData", "currentSheet");
}

function referenceDoc(uid) {
  return doc(db, "users", uid, "appData", "referenceLists");
}

function isAuthorizedUser(user) {
  return authorizedEmails.has((user?.email || "").toLowerCase());
}

function setAuthMessage(message) {
  const authUser = document.querySelector("#auth-user");
  if (authUser) {
    authUser.textContent = message;
  }
}

function setAuthUi(user) {
  const signInButton = document.querySelector("#sign-in");
  const signOutButton = document.querySelector("#sign-out");
  const authUser = document.querySelector("#auth-user");

  if (user) {
    if (!isAuthorizedUser(user)) {
      document.body.classList.add("auth-locked");
      signInButton.hidden = true;
      signOutButton.hidden = false;
      authUser.textContent = `${user.email || "This Google account"} is not authorized for this app.`;
      return;
    }

    document.body.classList.remove("auth-locked");
    signInButton.hidden = true;
    signOutButton.hidden = false;
    authUser.textContent = user.email || user.displayName || "Signed in";
    return;
  }

  document.body.classList.add("auth-locked");
  signInButton.hidden = false;
  signOutButton.hidden = true;
  authUser.textContent = "Sign in with Google to continue.";
}

export function requireGoogleSignIn(onReady) {
  const signInButton = document.querySelector("#sign-in");
  const signOutButton = document.querySelector("#sign-out");
  let initializedForUid = "";

  if (window.location.protocol === "file:") {
    document.body.classList.add("auth-locked");
    signInButton.disabled = true;
    signOutButton.hidden = true;
    setAuthMessage("Open http://localhost:8000 instead of this file to use Google sign-in.");
    return;
  }

  signInButton.addEventListener("click", async () => {
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.warn("Unable to sign in with Google", error);
      setAuthMessage(error.message || "Unable to sign in with Google.");
    }
  });

  signOutButton.addEventListener("click", async () => {
    initializedForUid = "";
    await signOut(auth);
  });

  onAuthStateChanged(auth, async (user) => {
    setAuthUi(user);
    if (!user || !isAuthorizedUser(user) || initializedForUid === user.uid) {
      return;
    }

    initializedForUid = user.uid;
    await onReady(user);
  });
}

export async function loadSheetData(uid) {
  const snapshot = await getDoc(sheetDoc(uid));
  return snapshot.exists() ? snapshot.data().value : null;
}

export async function saveSheetData(uid, value) {
  await setDoc(sheetDoc(uid), {
    value,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function loadReferenceData(uid) {
  const snapshot = await getDoc(referenceDoc(uid));
  return snapshot.exists() ? snapshot.data().value : null;
}

export async function saveReferenceData(uid, value) {
  await setDoc(referenceDoc(uid), {
    value,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function uploadCsvExport(uid, filename, csv) {
  const storageRef = ref(storage, `users/${uid}/exports/${filename}`);
  await uploadString(storageRef, csv, "raw", {
    contentType: "text/csv"
  });
}
