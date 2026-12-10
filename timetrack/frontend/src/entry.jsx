import { createRoot } from 'react-dom/client';

import WeeklyOverview from './features/weekly/WeeklyOverview.jsx';
import Analytics from './features/analytics/Analytics.jsx';
import LabelActivities from './features/label_activities/LabelActivities.jsx';

const rootElement = document.getElementById('timetrack-app-root');
const initialDataElement = document.getElementById('timetrack-page-data');

if (rootElement && initialDataElement) {
    const initialPage = JSON.parse(initialDataElement.textContent);
    createRoot(rootElement).render(initialPage.kind === 'analytics'
        ? <Analytics initialPage={initialPage} />
        : initialPage.kind === 'label-activities'
            ? <LabelActivities initialPage={initialPage} />
            : <WeeklyOverview initialPage={initialPage} />);
}
