import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { MobileBlockGate } from './components/MobileBlockGate.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MobileBlockGate>
      <App />
    </MobileBlockGate>
  </StrictMode>
);

