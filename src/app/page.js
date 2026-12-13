import { cookies } from 'next/headers';
import CrmShell from '../components/CrmShell';
import { getExpressApp } from '../lib/expressBridge';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function HomePage() {
  let user = null;
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('proaction_session')?.value || '';
    if (token) {
      const app = await getExpressApp();
      user = await app.resolveSessionFromToken(token);
    }
  } catch {
    user = null;
  }

  return <CrmShell initialAuthenticated={Boolean(user)} />;
}
