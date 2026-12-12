import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { httpApi } from './api';
import { DemoBanner } from './components/DemoNotes';
import { createDemoApi } from './demoApi';
import { keepStorageInMemory } from './memoryStorage';
import './index.css';

// `npm run build:demo` builds a static demo that has no server behind it.
const demo = import.meta.env.MODE === 'demo';

// The demo saves nothing: every choice lasts until the page is reloaded.
if (demo) {
  keepStorageInMemory();
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element in index.html');
}

createRoot(root).render(
  <StrictMode>
    {demo && <DemoBanner />}
    <App api={demo ? createDemoApi() : httpApi} />
  </StrictMode>,
);
