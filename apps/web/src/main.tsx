// First, before anything defines a Zod schema. See the file for why.
import './zod-config.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
// The width axis too: the designs use font-stretch from 106% to 112%. Served from our own origin.
import '@fontsource-variable/archivo/wdth.css';
import './styles/theme.css';
import './styles/components.css';
import './styles/app.css';
import { App } from './App.tsx';
import { onSessionEnded } from './session-ended.ts';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element in index.html');

// A request that answers 401 sends people to sign in, from any page. See session-ended.ts.
const sessionEnded = onSessionEnded({ invalidateQueries: (...args) => queryClient.invalidateQueries(...args) });
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => sessionEnded(error, query) }),
  mutationCache: new MutationCache({ onError: (error) => sessionEnded(error) }),
});

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
