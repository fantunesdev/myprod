import { useEffect, useState } from 'react';

function formatClock(totalSeconds) {
    const wholeSeconds = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(wholeSeconds / 3600);
    const minutes = Math.floor((wholeSeconds % 3600) / 60);
    const seconds = wholeSeconds % 60;

    return [hours, minutes, seconds]
        .map(value => String(value).padStart(2, '0'))
        .join(':');
}

function getCsrfToken() {
    return document.querySelector('#timetrack-csrf-form [name="csrfmiddlewaretoken"]')?.value;
}

export default function TimerPanel({ initialTimer }) {
    const [timer, setTimer] = useState(initialTimer);
    const [elapsedSeconds, setElapsedSeconds] = useState(initialTimer?.durationSeconds ?? 0);
    const [pendingAction, setPendingAction] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!timer || timer.status !== 'running') {
            setElapsedSeconds(timer?.durationSeconds ?? 0);
            return undefined;
        }

        const updateElapsedTime = () => {
            const elapsed = Math.floor((Date.now() - Date.parse(timer.timerStartedAt)) / 1000);
            setElapsedSeconds(timer.durationSeconds + Math.max(0, elapsed));
        };

        updateElapsedTime();
        const intervalId = window.setInterval(updateElapsedTime, 1000);
        return () => window.clearInterval(intervalId);
    }, [timer]);

    const openSessionModal = () => {
        document.querySelector('.tt-add-session')?.click();
    };

    const changeTimerState = async action => {
        if (!timer || pendingAction) return;

        setPendingAction(action);
        setError('');
        try {
            const csrfToken = getCsrfToken();
            const response = await fetch(timer.actions[action], {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    ...(csrfToken ? { 'X-CSRFToken': csrfToken } : {}),
                },
            });
            const result = await response.json();
            if (!response.ok || !result.updated) {
                throw new Error(result.error || 'Não foi possível atualizar o cronômetro.');
            }

            window.dispatchEvent(new CustomEvent('timetrack:timer-updated', { detail: result }));
            if (result.status === 'completed') {
                setTimer(null);
            } else {
                setTimer(currentTimer => ({
                    ...currentTimer,
                    status: result.status,
                    durationSeconds: result.duration_seconds,
                    timerStartedAt: result.timer_started_at,
                    actions: result.actions,
                }));
            }
            setPendingAction(null);
        } catch (requestError) {
            setError(requestError.message);
            setPendingAction(null);
        }
    };

    if (!timer) {
        return (
            <section className="tt-running tt-running-empty">
                <div><strong>Nenhum cronômetro em andamento</strong></div>
                <button className="btn btn-primary" type="button" onClick={openSessionModal}>
                    Iniciar cronômetro
                </button>
            </section>
        );
    }

    const isRunning = timer.status === 'running';

    return (
        <section className="tt-running" aria-live="polite">
            <div>
                <span className="tt-live-dot" />
                <strong>{isRunning ? 'Cronômetro em andamento' : 'Cronômetro pausado'}</strong>
                <span>{timer.description}</span>
                <time className="tt-running-clock">{formatClock(elapsedSeconds)}</time>
            </div>
            <div className="tt-inline-actions">
                {isRunning ? (
                    <button className="btn" type="button" disabled={Boolean(pendingAction)} onClick={() => changeTimerState('pause')}>
                        {pendingAction === 'pause' ? 'Pausando…' : 'Pausar'}
                    </button>
                ) : (
                    <button className="btn" type="button" disabled={Boolean(pendingAction)} onClick={() => changeTimerState('resume')}>
                        {pendingAction === 'resume' ? 'Retomando…' : 'Retomar'}
                    </button>
                )}
                <button className="btn btn-primary" type="button" disabled={Boolean(pendingAction)} onClick={() => changeTimerState('finish')}>
                    {pendingAction === 'finish' ? 'Finalizando…' : 'Finalizar'}
                </button>
            </div>
            {error && <p className="tt-errors" role="alert">{error}</p>}
        </section>
    );
}
