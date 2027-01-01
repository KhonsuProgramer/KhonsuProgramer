import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { useReplay } from './store/replay';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Guardar el progreso al cerrar o pasar a segundo plano (importante en Android).
window.addEventListener('pagehide', () => useReplay.getState().save());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    useReplay.getState().pause();
    useReplay.getState().save();
  }
});

// PWA: instalable en Android y escritorio. No aplica dentro de Electron (file://).
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}
