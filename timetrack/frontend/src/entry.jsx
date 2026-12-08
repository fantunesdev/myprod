import { createRoot } from 'react-dom/client';

import TimerPanel from './features/timer/TimerPanel.jsx';

const rootElement = document.getElementById('timetrack-timer-root');
const initialDataElement = document.getElementById('timetrack-timer-data');

if (rootElement && initialDataElement) {
    const initialTimer = JSON.parse(initialDataElement.textContent);
    createRoot(rootElement).render(<TimerPanel initialTimer={initialTimer} />);
}
