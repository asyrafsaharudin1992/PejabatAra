import {StrictMode, Suspense, lazy} from 'react';
import {createRoot} from 'react-dom/client';
import OfficeLobby from './OfficeLobby.tsx';
import './index.css';
import { installDeviceFetch } from './lib/device';
import { AppErrorBoundary, installUpdateRecovery } from './AppErrorBoundary';

installDeviceFetch();
installUpdateRecovery();
// Everything from the Individual Sign In page onward (hub, leave, profile, assessments, incentives) is drawn a little smaller on phones.
const syncPhoneScale = () => document.documentElement.classList.toggle('compact-phone', /^#office\/(individual|assessment|incentives)/.test(window.location.hash));
syncPhoneScale(); window.addEventListener('hashchange', syncPhoneScale);
// Split desktop + phone preview, only when running locally with `npm run dev` (not part of the live build).
const DevShell = import.meta.env.DEV ? lazy(() => import('./DevPhoneView.tsx')) : null;
const AttendanceDemo = import.meta.env.DEV && new URLSearchParams(window.location.search).has('attendanceDemo') ? lazy(() => import('./DevAttendanceDemo.tsx')) : null;
const LocationDemo = import.meta.env.DEV && new URLSearchParams(window.location.search).has('locationDemo') ? lazy(() => import('./DevLocationDemo.tsx')) : null;
const FormDemo = import.meta.env.DEV && new URLSearchParams(window.location.search).has('formDemo') ? lazy(() => import('./DevFormDemo.tsx')) : null;
const app = <AppErrorBoundary><OfficeLobby /></AppErrorBoundary>;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {FormDemo ? <Suspense fallback={null}><FormDemo /></Suspense> : AttendanceDemo ? <Suspense fallback={null}><AttendanceDemo /></Suspense> : LocationDemo ? <Suspense fallback={null}><LocationDemo /></Suspense> : DevShell ? <Suspense fallback={null}><DevShell>{app}</DevShell></Suspense> : app}
  </StrictMode>,
);
