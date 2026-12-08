import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './lib/cleanMediaShare';
import './lib/localFirstStorage';
import './lib/backupRestore';
import './lib/lightweightScaleHooks';
import {appUpdater} from './lib/appUpdater';

appUpdater.ensureServiceWorkerRegistered();

createRoot(document.getElementById('root')!).render(<App />);
