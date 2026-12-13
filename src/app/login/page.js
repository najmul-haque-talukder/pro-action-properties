import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import CrmShell from '../../components/CrmShell';
import { getExpressApp } from '../../lib/expressBridge';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function LoginPage() {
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

  if (user) {
    redirect('/');
  }

  return <CrmShell initialAuthenticated={false} />;
}
