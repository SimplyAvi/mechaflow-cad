import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import PrecisionRoute from './precision/PrecisionRoute';
import { isPrecisionRoute } from './precision/route';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPrecisionRoute(window.location.search) ? <PrecisionRoute /> : <App />}
  </StrictMode>,
);
