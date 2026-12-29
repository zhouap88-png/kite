import React from 'react';
import ReactDOM from 'react-dom/client';
import './utils/ime';
import App from './App';
import './index.css';

document.documentElement.dataset.platform = window.relayApi?.platform;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
