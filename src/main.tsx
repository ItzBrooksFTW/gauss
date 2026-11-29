import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { OsdToast } from './components/OsdToast';
import { TrayMenu } from './components/TrayMenu';
import './index.css';

const view =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('view')
    : null;

if (view === 'tray' || view === 'osd') {
  document.documentElement.classList.add('tray-popup');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {view === 'tray' ? <TrayMenu /> : view === 'osd' ? <OsdToast /> : <App />}
  </StrictMode>
);
