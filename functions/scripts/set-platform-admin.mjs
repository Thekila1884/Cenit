import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Uso: npm run set-platform-admin -- correo@vendedores.site');
  process.exitCode = 1;
} else {
  initializeApp({ credential: applicationDefault() });
  const auth = getAuth();
  const db = getFirestore();
  const user = await auth.getUserByEmail(email);
  const profileSnapshot = await db.doc(`users/${user.uid}`).get();
  const profile = profileSnapshot.data();
  if (!profileSnapshot.exists || profile.active !== true || profile.role !== 'admin'
    || typeof profile.companyId !== 'string' || !/^(\d{4}|\d{10})$/.test(profile.companyId)) {
    throw new Error('La cuenta debe tener un perfil activo de administrador con empresa asignada.');
  }
  const companyRef = db.doc(`companies/${profile.companyId}`);
  const companySnapshot = await companyRef.get();
  if (!companySnapshot.exists || companySnapshot.get('active') !== true
    || companySnapshot.get('name') !== 'Vendors, S.A.') {
    throw new Error('La cuenta debe pertenecer a la empresa activa Vendors, S.A.');
  }

  await companyRef.set({ platformOwner: true }, { merge: true });
  await auth.setCustomUserClaims(user.uid, {
    ...(user.customClaims ?? {}),
    platformAdmin: true,
  });
  console.log(`Permiso de gestión de empresas asignado a ${email}.`);
  console.log('La persona debe volver a iniciar sesión para renovar sus permisos.');
}
