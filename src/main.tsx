import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TDSMobileAITProvider } from '@toss/tds-mobile-ait';
import { APP_IDENTITY } from './config/identity';
import { App } from './App';
import './styles/app.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <TDSMobileAITProvider brandPrimaryColor={APP_IDENTITY.primaryColor}>
        <App />
      </TDSMobileAITProvider>
    </StrictMode>,
  );
}
