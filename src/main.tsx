import { createRoot } from 'react-dom/client';
import './shared/board.css';
import './ui/app.css';
import { store } from './data/store.ts';
import { App } from './ui/app.tsx';
import { startPwa } from './ui/pwa.ts';

createRoot(document.getElementById('app')!).render(<App />);
void store.load();
// Asks the browser not to clear the board when space is low.
if (navigator.storage && navigator.storage.persist) void navigator.storage.persist().catch(() => undefined);
void startPwa();
