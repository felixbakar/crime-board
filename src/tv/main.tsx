import { createRoot } from 'react-dom/client';
import '../shared/board.css';
import './tv.css';
import { store } from '../data/store.ts';
import { Tv } from './tv.tsx';

createRoot(document.getElementById('app')!).render(<Tv />);
void store.load();

// The tv stays on for hours, and nobody wants to press anything on it: a new version loads itself.
setInterval(() => {
  const q = new XMLHttpRequest();
  q.open('GET', '../version.json?' + Date.now());
  q.onload = () => { try { const v = JSON.parse(q.responseText).version; if (v && v !== __VERSION__) location.reload(); } catch { /* try again later */ } };
  q.send();
}, 10 * 60 * 1000);
