import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadData } from './store';
import { App, useThemeAttrs } from './ui/App';
import { WidgetWindow } from './ui/Widgets';
import './ui/styles.css';

function WidgetRoot() {
  useThemeAttrs();
  return <WidgetWindow />;
}

const isWidget = new URLSearchParams(location.search).has('widget');
loadData().finally(() => {
  createRoot(document.getElementById('root')!).render(<StrictMode>{isWidget ? <WidgetRoot /> : <App />}</StrictMode>);
});
