import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import ErrorPage from './components/ErrorPage';
import './styles/tokens.css';
import './styles/app.css';
import './styles/platform.css';
import './styles/passport.css';
import './styles/daily.css';
import './styles/cards.css';
import './styles/data.css';

// Replaces the first paint and the no-JavaScript page that index.html holds.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary fallback={<ErrorPage />}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
