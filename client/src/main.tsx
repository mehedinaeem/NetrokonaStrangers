import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerPwa } from './lib/registerPwa';
const AdminApp = React.lazy(() =>
  import('./admin/AdminApp').then((module) => ({ default: module.AdminApp })),
);
registerPwa();
import { App } from './App';
import './styles.css';
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {window.location.pathname === '/admin' ||
    window.location.pathname.startsWith('/admin/') ? (
      <React.Suspense
        fallback={
          <p role="status">Loading staff access… / প্রশাসকের পাতা লোড হচ্ছে…</p>
        }
      >
        <AdminApp />
      </React.Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
