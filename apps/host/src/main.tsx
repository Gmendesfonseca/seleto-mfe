import { configureAuth } from '@seleto/auth';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { config } from './config';
import './styles.css';

configureAuth({ apiUrl: config.apiUrl, fixtures: config.useFixtures });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
