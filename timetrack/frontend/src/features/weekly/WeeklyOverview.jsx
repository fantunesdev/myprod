import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import RecordFormContent, { RecordDetailContent } from '../records/RecordDialogContent.jsx';
import SessionFormContent, { SessionDetailContent } from '../sessions/SessionDialogContent.jsx';
import TimerPanel from '../timer/TimerPanel.jsx';
import Classification from '../classification/Classification.jsx';
import { conceptsWithoutDuplicateLabels } from '../shared/classificationDisplay.js';

function parseDate(value) {
    return new Date(`${value}T00:00:00Z`);
}

function capitalize(value) {
    return value ? `${value[0].toLocaleUpperCase('pt-BR')}${value.slice(1)}` : value;
}

function formatWeekRange(start, end) {
    const month = value => capitalize(new Intl.DateTimeFormat('pt-BR', {
        month: 'long',
        timeZone: 'UTC',
    }).format(parseDate(value)));
    const startDate = parseDate(start);
    const endDate = parseDate(end);
    return `${startDate.getUTCDate()} de ${month(start)} – ${endDate.getUTCDate()} de ${month(end)} de ${endDate.getUTCFullYear()}`;
}

function formatSessionDate(value) {
    const date = parseDate(value);
    const weekday = new Intl.DateTimeFormat('pt-BR', {
        weekday: 'short',
        timeZone: 'UTC',
    }).format(date).replace(/\.$/, '');
    return {
        day: `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`,
        weekday: capitalize(weekday),
    };
}

function formatDuration(seconds) {
    const whole = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(whole / 3600);
    const minutes = Math.floor((whole % 3600) / 60);
    return hours ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}m`;
}

function truncate(text, limit = 120) {
    const preview = (text || '').replace(/```[\s\S]*?```/g, ' Trecho de código ').replace(/`([^`]+)`/g, '$1').replace(/\s+/g, ' ').trim();
    const characters = Array.from(preview);
    return characters.length > limit ? `${characters.slice(0, limit - 1).join('')}…` : preview;
}

function HoursChart({ totals }) {
    const canvasRef = useRef(null);
    const chartRef = useRef(null);

    useEffect(() => {
        const Chart = window.Chart;
        if (!Chart || !canvasRef.current) return undefined;

        const formatHoursTick = value => {
            const totalMinutes = Math.round(Number(value) * 60);
            const hours = Math.floor(totalMinutes / 60);
            const minutes = totalMinutes % 60;
            if (!hours) return `${minutes}m`;
            return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
        };

        chartRef.current = new Chart(canvasRef.current.getContext('2d'), {
            type: 'bar',
            data: {
                labels: [],
                datasets: [{
                    label: 'Horas',
                    data: [],
                    backgroundColor: 'rgba(139, 0, 0, 0.78)',
                    borderColor: 'rgba(139, 0, 0, 1)',
                    borderWidth: 1,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                legend: { display: false },
                scales: {
                    yAxes: [{
                        ticks: {
                            beginAtZero: true,
                            stepSize: 0.25,
                            callback: value => formatHoursTick(value),
                        },
                        scaleLabel: { display: true, labelString: 'Tempo investido' },
                    }],
                },
                tooltips: {
                    callbacks: { label: item => formatHoursTick(item.yLabel) },
                },
            },
        });

        return () => {
            chartRef.current?.destroy();
            chartRef.current = null;
        };
    }, []);

    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.data.labels = totals.map(item => item.name);
        chart.data.datasets[0].data = totals.map(item => item.seconds / 3600);
        chart.update(0);
    }, [totals]);

    return <canvas ref={canvasRef} aria-label="Gráfico de barras do tempo agrupado" role="img" />;
}

function SummaryToggle({ id, label, collapsed, onToggle }) {
    return (
        <button
            type="button"
            className="summary-box-toggle"
            aria-expanded={!collapsed}
            aria-controls={id}
            aria-label={`${collapsed ? 'Expandir' : 'Minimizar'} ${label}`}
            onClick={onToggle}
        >
            <i className={`fa-solid ${collapsed ? 'fa-caret-down' : 'fa-caret-up'}`} aria-hidden="true" />
        </button>
    );
}

function SessionRow({ entry, liveSeconds, timerActionPending, onOpenDialog, onTimerAction }) {
    const date = formatSessionDate(entry.occurredOn);
    const durationSeconds = liveSeconds ?? entry.durationSeconds;
    const statusLabels = { running: 'Em andamento', paused: 'Pausada', completed: 'Concluída' };
    const visibleConcepts = conceptsWithoutDuplicateLabels(entry.labels, entry.concepts);

    return (
        <tr
            data-entry-id={entry.id}
            data-label-ids={entry.labels.map(label => label.id).join(',')}
            data-concept-ids={entry.concepts.map(concept => concept.id).join(',')}
        >
            <td>
                <time className="tt-session-date" dateTime={entry.occurredOn}>
                    <span>{date.day}</span><small>({date.weekday})</small>
                </time>
            </td>
            <td className="tt-session-description">
                <strong>{entry.description}</strong>
                {entry.notes && <span>{truncate(entry.notes)}</span>}
            </td>
            <td>
                {entry.labels.map(label => <span className="tt-label" key={`label-${label.id}`}>{label.name}</span>)}
                {visibleConcepts.map(concept => <span className="tt-label" key={`concept-${concept.id}`}>{concept.name}</span>)}
                {!entry.labels.length && !entry.concepts.length && <span className="tt-muted">—</span>}
            </td>
            <td><span className={`tt-status tt-status-${entry.status}`}>{statusLabels[entry.status]}</span></td>
            <td className="tt-number" data-live-entry={entry.status === 'running' ? '' : undefined}>
                {formatDuration(durationSeconds)}
            </td>
            <td className="tt-row-actions">
                <div className="tt-session-icon-actions">
                    <button className="tt-icon-action" type="button" onClick={() => onOpenDialog('session-detail', entry.urls.detail, `Sessão ${date.day}`)} title="Ver sessão" aria-label="Ver sessão">
                        <i className="fa-solid fa-file-lines action-icon" aria-hidden="true" />
                    </button>
                    <button className="tt-icon-action" type="button" onClick={() => onOpenDialog('session-form', entry.urls.edit, 'Editar sessão')} title="Editar sessão" aria-label="Editar sessão">
                        <i className="fa-solid fa-pen-to-square" aria-hidden="true" />
                    </button>
                    <button className="tt-icon-action" type="button" onClick={() => onOpenDialog('session-form', entry.urls.duplicate, 'Duplicar sessão')} title="Duplicar sessão" aria-label="Duplicar sessão">
                        <i className="fa-solid fa-copy" aria-hidden="true" />
                    </button>
                </div>
                {entry.status === 'paused' && (
                    <>
                        <button className="btn" type="button" disabled={timerActionPending} onClick={() => onTimerAction(entry.urls.resume, entry.id, 'resume')}>
                            {timerActionPending === 'resume' ? 'Retomando…' : 'Retomar'}
                        </button>
                        <button className="btn btn-primary" type="button" disabled={timerActionPending} onClick={() => onTimerAction(entry.urls.finish, entry.id, 'finish')}>
                            {timerActionPending === 'finish' ? 'Finalizando…' : 'Finalizar'}
                        </button>
                    </>
                )}
            </td>
        </tr>
    );
}

export default function WeeklyOverview({ initialPage }) {
    const [page, setPage] = useState(initialPage);
    const [classificationPage, setClassificationPage] = useState(initialPage.kind === 'classification' && initialPage.openInModal ? initialPage : null);
    const [timer, setTimer] = useState(initialPage.timer);
    const [now, setNow] = useState(Date.now());
    const [collapsed, setCollapsed] = useState({});
    const [loading, setLoading] = useState(false);
    const [navigationError, setNavigationError] = useState('');
    const [dialog, setDialog] = useState(null);
    const [notice, setNotice] = useState('');
    const [timerActionPending, setTimerActionPending] = useState(null);
    const requestController = useRef(null);
    const dialogController = useRef(null);
    const dialogElement = useRef(null);
    const dialogBackdropPointer = useRef(false);
    const csrfToken = document.querySelector('#timetrack-csrf-form [name="csrfmiddlewaretoken"]')?.value;

    const navigate = useCallback(async (url, { pushHistory = true } = {}) => {
        requestController.current?.abort();
        const controller = new AbortController();
        requestController.current = controller;
        setLoading(true);
        setNavigationError('');
        try {
            const target = new URL(url, window.location.href);
            let requestTarget = target;
            const path = target.pathname;
            const modalName = target.searchParams.get('modal');
            const requestedSection = target.searchParams.get('section');
            const modalTreeId = target.searchParams.get('arvore');
            const treeMatch = path.match(/\/arvores\/(\d+)\//);
            const section = requestedSection || (path.includes('/etiquetas/') ? 'labels'
                : path.includes('/conceitos/') ? 'concepts'
                    : path.includes('/arvores/') ? (treeMatch ? 'tree-detail' : 'trees')
                    : modalName ? (modalTreeId ? 'tree-detail' : ({ etiquetas: 'labels', conceitos: 'concepts', metricas: 'metrics', arvores: 'trees' })[modalName]) : null);
            const treeId = treeMatch?.[1] || modalTreeId;
            if (section) {
                requestTarget = new URL(initialPage.apiUrl || initialPage.urls?.classificationApi, window.location.origin);
                requestTarget.searchParams.set('section', section);
                if (treeId) requestTarget.searchParams.set('tree', treeId);
            }
            const response = await fetch(requestTarget, {
                signal: controller.signal,
                credentials: 'same-origin',
                headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
            });
            if (!response.ok || response.redirected) throw new Error('Não foi possível carregar esta tela.');
            const nextPage = await response.json();
            if (section) {
                nextPage.apiUrl = initialPage.apiUrl || initialPage.urls?.classificationApi;
                nextPage.backUrl = nextPage.section === 'tree-detail' ? '/timetrack/arvores/' : '/timetrack/';
            }
            if (pushHistory) {
                const nextState = section ? { timetrackModal: true } : {};
                if (section && window.history.state?.timetrackModal) {
                    window.history.replaceState(nextState, '', target);
                } else {
                    window.history.pushState(nextState, '', target);
                }
            }
            if (section) {
                setClassificationPage(nextPage);
            } else {
                setClassificationPage(null);
                setPage(nextPage);
                setTimer(nextPage.timer ?? null);
            }
        } catch (error) {
            if (error.name !== 'AbortError') setNavigationError(error.message);
        } finally {
            if (requestController.current === controller) {
                requestController.current = null;
                setLoading(false);
            }
        }
    }, []);

    const openDialog = useCallback(async (kind, url, title) => {
        dialogController.current?.abort();
        const controller = new AbortController();
        dialogController.current = controller;
        setNotice('');
        setDialog({ kind, url, title, loading: true, data: null, error: '' });
        try {
            const response = await fetch(url, {
                signal: controller.signal,
                credentials: 'same-origin',
                headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
            });
            if (!response.ok || response.redirected) throw new Error('Não foi possível carregar os dados. Atualize a página e tente novamente.');
            const data = await response.json();
            setDialog(current => current?.url === url ? { ...current, kind: data.kind || kind, title: data.title || title, loading: false, data } : current);
        } catch (error) {
            if (error.name !== 'AbortError') {
                setDialog(current => current?.url === url ? { ...current, loading: false, error: error.message } : current);
            }
        } finally {
            if (dialogController.current === controller) dialogController.current = null;
        }
    }, []);

    useEffect(() => {
        const element = dialogElement.current;
        if (!element) return;
        if (dialog && !element.open) element.showModal();
        if (!dialog && element.open) element.close();
    }, [dialog]);

    const closeDialog = () => {
        dialogController.current?.abort();
        dialogController.current = null;
        setDialog(null);
    };

    const sendDialogMutation = async (url, body, options = {}) => {
        try {
            if (csrfToken && !body.has('csrfmiddlewaretoken')) body.set('csrfmiddlewaretoken', csrfToken);
            const response = await fetch(url, {
                method: 'POST',
                body,
                credentials: 'same-origin',
                headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    ...(csrfToken ? { 'X-CSRFToken': csrfToken } : {}),
                },
            });
            if (response.redirected) throw new Error('Sua sessão expirou. Atualize a página e entre novamente.');
            const result = await response.json();
            if (!response.ok) {
                const errors = Object.fromEntries(Object.entries(result.errors || {}).map(([field, fieldErrors]) => [
                    field,
                    fieldErrors.map(error => typeof error === 'string' ? error : error.message),
                ]));
                return { ok: false, errors, error: Object.values(errors).flat().join(' ') };
            }
            if (result.returnUrl) {
                window.location.assign(result.returnUrl);
                return { ok: true, data: result };
            }
            if (options.keepDialogOpen) return { ok: true, data: result };

            closeDialog();
            setNotice(options.successMessage || 'Alterações salvas.');
            await navigate(window.location.href, { pushHistory: false });
            return { ok: true, data: result };
        } catch (error) {
            return { ok: false, error: error.message || 'Não foi possível concluir a operação.' };
        }
    };

    useEffect(() => {
        const onPopState = () => navigate(window.location.href, { pushHistory: false });
        window.addEventListener('popstate', onPopState);
        return () => {
            window.removeEventListener('popstate', onPopState);
            requestController.current?.abort();
        };
    }, [navigate]);

    useEffect(() => {
        if (new URLSearchParams(window.location.search).has('modal')) {
            navigate(window.location.href, { pushHistory: false });
        }
    }, [navigate]);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const cardId = params.get('registrar_cartao');
        const sessionId = params.get('abrir_sessao');
        const editSessionId = params.get('editar_sessao');
        if (!cardId && !sessionId && !editSessionId) return;
        params.delete('registrar_cartao');
        params.delete('abrir_sessao');
        params.delete('editar_sessao');
        const query = params.toString();
        window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
        if (cardId) {
            const url = new URL(page.urls.quickSession, window.location.origin);
            url.searchParams.set('card_id', cardId);
            openDialog('session-form', url.toString(), 'Registrar tempo no cartão');
        } else if (/^\d+$/.test(editSessionId)) {
            openDialog('session-form', `/timetrack/sessoes/${editSessionId}/editar/modal/`, 'Editar sessão');
        } else if (/^\d+$/.test(sessionId)) {
            openDialog('session-detail', `/timetrack/sessoes/${sessionId}/detalhe/modal/`, 'Detalhe da sessão');
        }
    }, [openDialog, page.urls?.quickSession]);

    useEffect(() => {
        if (initialPage.kind !== 'classification' || !initialPage.openInModal || !initialPage.weekUrl) return undefined;
        const controller = new AbortController();
        fetch(initialPage.weekUrl, {
            signal: controller.signal,
            credentials: 'same-origin',
            headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
        }).then(response => {
            if (!response.ok || response.redirected) throw new Error('Não foi possível carregar a semana.');
            return response.json();
        }).then(weeklyPage => {
            setPage(weeklyPage);
            setTimer(weeklyPage.timer ?? null);
        }).catch(error => {
            if (error.name !== 'AbortError') setNavigationError(error.message);
        });
        return () => controller.abort();
    }, [initialPage]);

    useEffect(() => {
        if (timer?.status !== 'running') return undefined;
        const interval = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(interval);
    }, [timer]);

    const runningEntry = page.entries?.find(entry => entry.id === timer?.id && entry.status === 'running') ?? null;
    const liveSeconds = timer?.status === 'running'
        ? timer.durationSeconds + Math.max(0, Math.floor((now - Date.parse(timer.timerStartedAt)) / 1000))
        : null;
    const liveDelta = runningEntry && liveSeconds !== null ? liveSeconds - runningEntry.durationSeconds : 0;
    const selectedTotals = useMemo(() => (page.selectedTotals || []).map(total => {
        const ids = page.grouping === 'concepts'
            ? runningEntry?.concepts.map(concept => concept.id)
            : runningEntry?.labels.map(label => label.id);
        const seconds = total.seconds + (ids?.includes(total.id) ? liveDelta : 0);
        return { ...total, seconds, durationLabel: formatDuration(seconds) };
    }), [page, runningEntry, liveDelta]);
    if (page.kind === 'classification') {
        if (initialPage.openInModal) return <div className="tt-page" role="status">{navigationError || 'Carregando semana…'}</div>;
        return <Classification initialPage={page} navigate={navigate} reload={() => navigate(window.location.href, { pushHistory: false })} onNotice={setNotice} navigationError={navigationError} />;
    }

    const totalSeconds = page.totalSeconds + liveDelta;
    const sessionWeekUrl = (grouping) => {
        const url = new URL(page.week.selfUrl, window.location.href);
        url.searchParams.set('agrupar', grouping === 'concepts' ? 'conceitos' : 'etiquetas');
        return `${url.pathname}${url.search}`;
    };
    const navigateLink = event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(event.currentTarget.href);
    };
    const toggle = id => setCollapsed(current => ({ ...current, [id]: !current[id] }));

    const handleTimerUpdated = result => {
        setTimer(current => result.status === 'completed' ? null : ({
            ...current,
            id: result.id,
            description: result.description,
            status: result.status,
            durationSeconds: result.duration_seconds,
            timerStartedAt: result.timer_started_at,
            actions: result.actions,
        }));
        setPage(current => {
            const entry = current.entries.find(item => item.id === result.id);
            if (!entry) return current;
            const delta = result.duration_seconds - entry.durationSeconds;
            return {
                ...current,
                totalSeconds: current.totalSeconds + delta,
                totalLabel: formatDuration(current.totalSeconds + delta),
                entries: current.entries.map(item => item.id === result.id ? {
                    ...item,
                    status: result.status,
                    durationSeconds: result.duration_seconds,
                    durationLabel: formatDuration(result.duration_seconds),
                } : item),
                selectedTotals: current.selectedTotals.map(total => {
                    const ids = current.grouping === 'concepts'
                        ? entry.concepts.map(concept => concept.id)
                        : entry.labels.map(label => label.id);
                    const seconds = total.seconds + (ids.includes(total.id) ? delta : 0);
                    return { ...total, seconds, durationLabel: formatDuration(seconds) };
                }),
            };
        });
    };

    const changeRowTimerState = async (url, entryId, action) => {
        if (timerActionPending) return;
        setTimerActionPending(`${entryId}:${action}`);
        setNavigationError('');
        const body = new FormData();
        if (csrfToken) body.set('csrfmiddlewaretoken', csrfToken);
        try {
            const response = await fetch(url, {
                method: 'POST',
                body,
                credentials: 'same-origin',
                headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    ...(csrfToken ? { 'X-CSRFToken': csrfToken } : {}),
                },
            });
            const result = await response.json();
            if (!response.ok || !result.updated) throw new Error(result.error || 'Não foi possível atualizar o cronômetro.');
            window.dispatchEvent(new CustomEvent('timetrack:timer-updated', { detail: result }));
            handleTimerUpdated(result);
        } catch (error) {
            setNavigationError(error.message);
        } finally {
            setTimerActionPending(null);
        }
    };

    const renderToggle = (id, label) => (
        <SummaryToggle id={`${id}-body`} label={label} collapsed={Boolean(collapsed[id])} onToggle={() => toggle(id)} />
    );

    return (
        <div className="tt-page" data-grouping={page.grouping} aria-busy={loading}>
            <div className="tt-heading">
                <div>
                    <p className="tt-eyebrow">REGISTRO DE TEMPO</p>
                    <h1>Visão semanal</h1>
                    <p>{formatWeekRange(page.week.start, page.week.end)} · Semana {page.week.number}</p>
                </div>
                <div className="tt-actions">
                    <a className="btn" href={page.urls.analytics}>Análises</a>
                    <a className="btn" href={page.urls.labelActivities}>Atividades por etiqueta</a>
                    <button className="btn tt-classification-open" type="button" onClick={() => navigate(page.urls.labels)}>
                        <i className="fa-solid fa-tags" aria-hidden="true" /> Classificação
                    </button>
                </div>
            </div>

            <nav className="tt-week-nav" aria-label="Navegar entre semanas">
                <a href={page.week.previousUrl} onClick={navigateLink} aria-label="Semana anterior" title="Semana anterior"><i className="fa-solid fa-chevron-left" aria-hidden="true" /></a>
                <a href={page.week.currentUrl} onClick={navigateLink} aria-label="Semana atual" title="Semana atual"><i className="fa-regular fa-calendar" aria-hidden="true" /></a>
                <a href={page.week.nextUrl} onClick={navigateLink} aria-label="Próxima semana" title="Próxima semana"><i className="fa-solid fa-chevron-right" aria-hidden="true" /></a>
            </nav>

            <TimerPanel
                key={`${timer?.id ?? 'none'}-${timer?.status ?? 'none'}-${timer?.durationSeconds ?? 0}-${timer?.timerStartedAt ?? ''}`}
                initialTimer={timer}
                onTimerUpdated={handleTimerUpdated}
                onStartSession={() => openDialog('session-form', page.urls.quickSession, 'Nova sessão')}
            />

            {navigationError && <div className="tt-message" role="alert">{navigationError}</div>}
            {notice && <div className="tt-message" role="status">{notice}</div>}
            {page.messages.map((message, index) => <div className={`tt-message ${message.tags}`} role="status" key={`${index}-${message.text}`}>{message.text}</div>)}

            <section className="tt-summary-grid" aria-label="Resumo semanal de tempo">
                <article className="tt-panel tt-total-card">
                    <span className="tt-muted">Tempo investido</span>
                    <strong className="tt-total" data-live-total>{formatDuration(totalSeconds)}</strong>
                    <span className="tt-muted">{page.sessionCount} {page.sessionCount === 1 ? 'sessão' : 'sessões'}</span>
                </article>

                <div className="box box-primary summary-box tt-summary-card">
                    <div className="box-header with-border">
                        <h3 className="box-title">Tempo por {page.grouping === 'concepts' ? 'conceito' : 'etiqueta'}</h3>
                        <div className="tt-card-actions">
                            <div className="tt-inline-actions">
                                <a className={`btn${page.grouping === 'labels' ? ' btn-primary' : ''}`} href={sessionWeekUrl('labels')} onClick={navigateLink}>Etiquetas</a>
                                <a className={`btn${page.grouping === 'concepts' ? ' btn-primary' : ''}`} href={sessionWeekUrl('concepts')} onClick={navigateLink}>Conceitos</a>
                            </div>
                            {renderToggle('totals', `Tempo por ${page.grouping === 'concepts' ? 'conceito' : 'etiqueta'}`)}
                        </div>
                    </div>
                    <div className="box-body" id="totals-body" hidden={Boolean(collapsed.totals)}>
                        {selectedTotals.length ? (
                            <div className="tt-table-wrap">
                                <table className="tt-table">
                                    <thead><tr><th>{page.grouping === 'concepts' ? 'Conceito' : 'Etiqueta'}</th><th className="tt-number">Tempo</th></tr></thead>
                                    <tbody>{selectedTotals.map(item => (
                                        <tr key={item.id}><td><span className="tt-label">{item.name}</span></td><td className="tt-number" data-group-total data-group-id={item.id}>{item.durationLabel}</td></tr>
                                    ))}</tbody>
                                </table>
                            </div>
                        ) : <p className="tt-empty-inline">Ainda não há tempo associado a {page.grouping === 'concepts' ? 'conceitos' : 'etiquetas'} nesta semana.</p>}
                    </div>
                </div>
            </section>

            <section className="box box-primary summary-box tt-data-card">
                <div className="box-header with-border">
                    <h3 className="box-title">Horas por {page.grouping === 'concepts' ? 'conceito' : 'etiqueta'}</h3>
                    {renderToggle('chart', `Horas por ${page.grouping === 'concepts' ? 'conceito' : 'etiqueta'}`)}
                </div>
                <div className="box-body" id="chart-body" hidden={Boolean(collapsed.chart)}>
                    {selectedTotals.length ? (
                        <>
                            <p className="tt-card-description">Os totais {page.grouping === 'concepts' ? 'dos conceitos' : 'das etiquetas'} podem se sobrepor.</p>
                            <div className="tt-chart"><HoursChart totals={selectedTotals} /></div>
                        </>
                    ) : <p className="tt-empty-inline">Adicione etiquetas às sessões para visualizar o gráfico.</p>}
                </div>
            </section>

            <section className="box box-primary summary-box tt-data-card">
                <div className="box-header with-border">
                    <h3 className="box-title">Sessões</h3>
                    <div className="tt-card-actions">
                        <button className="btn btn-primary tt-add-session" type="button" onClick={() => openDialog('session-form', page.urls.quickSession, 'Nova sessão')}><i className="fa-solid fa-plus" aria-hidden="true" /><span>Adicionar sessão</span></button>
                        {renderToggle('sessions', 'Sessões')}
                    </div>
                </div>
                <div className="box-body" id="sessions-body" hidden={Boolean(collapsed.sessions)}>
                    {page.entries.length ? (
                        <div className="tt-table-wrap">
                            <table className="tt-table tt-session-table">
                                <thead><tr><th>Data</th><th>Descrição</th><th>Classificação</th><th>Situação</th><th className="tt-number">Tempo</th><th /></tr></thead>
                                <tbody>{page.entries.map(entry => (
                                    <SessionRow
                                        entry={entry}
                                        key={entry.id}
                                        liveSeconds={entry.id === runningEntry?.id && liveSeconds !== null ? liveSeconds : null}
                                        timerActionPending={timerActionPending?.startsWith(`${entry.id}:`) ? timerActionPending.split(':')[1] : null}
                                        onOpenDialog={openDialog}
                                        onTimerAction={changeRowTimerState}
                                    />
                                ))}</tbody>
                            </table>
                        </div>
                    ) : <p className="tt-empty-inline">Nenhuma sessão registrada nesta semana.</p>}
                </div>
            </section>

            <section className="box box-primary summary-box tt-data-card">
                <div className="box-header with-border">
                    <h3 className="box-title">Registros</h3>
                    <div className="tt-card-actions">
                        <button className="btn btn-primary" type="button" onClick={() => openDialog('record-form', page.urls.newRecord, 'Novo registro')}><i className="fa-solid fa-plus" aria-hidden="true" /> Novo registro</button>
                        {renderToggle('records', 'Registros')}
                    </div>
                </div>
                <div className="box-body" id="records-body" hidden={Boolean(collapsed.records)}>
                    {page.records.length ? (
                        <div className="tt-table-wrap">
                            <table className="tt-table tt-record-table">
                                <thead><tr><th>Data</th><th>Registro</th><th>Ações</th></tr></thead>
                                <tbody>{page.records.map(record => {
                                    const date = formatSessionDate(record.occurredOn);
                                    return (
                                        <tr key={record.id}>
                                            <td><time className="tt-session-date" dateTime={record.occurredOn}><span>{date.day}</span><small>({date.weekday})</small></time></td>
                                            <td className="tt-record-cell">{record.content}</td>
                                            <td><div className="tt-inline-actions">
                                                <button className="tt-icon-action" type="button" onClick={() => openDialog('record-detail', record.urls.detail, 'Registro')} title="Ver registro" aria-label="Ver registro"><i className="fa-solid fa-file-lines" aria-hidden="true" /></button>
                                                <button className="tt-icon-action" type="button" onClick={() => openDialog('record-form', record.urls.edit, 'Editar registro')} title="Editar registro" aria-label="Editar registro"><i className="fa-solid fa-pen-to-square" aria-hidden="true" /></button>
                                            </div></td>
                                        </tr>
                                    );
                                })}</tbody>
                            </table>
                        </div>
                    ) : <p className="tt-empty-inline">Nenhum registro nesta semana.</p>}
                </div>
            </section>

            <dialog
                className={`tt-dialog tt-action-dialog${dialog?.data?.kind === 'session-detail' ? ' tt-session-detail-dialog' : ''}`}
                ref={dialogElement}
                aria-labelledby="timetrack-dialog-title"
                onCancel={event => { event.preventDefault(); closeDialog(); }}
                onClose={() => { if (dialog) closeDialog(); }}
                onPointerDown={event => { dialogBackdropPointer.current = event.target === event.currentTarget; }}
                onClick={event => {
                    const clickedBackdrop = event.target === event.currentTarget && dialogBackdropPointer.current;
                    dialogBackdropPointer.current = false;
                    if (clickedBackdrop) closeDialog();
                }}
            >
                <div className="tt-dialog-heading">
                    <h2 id="timetrack-dialog-title">{dialog?.data?.title || dialog?.title || 'Timetrack'}</h2>
                    <button className="tt-dialog-close" type="button" onClick={closeDialog} aria-label="Fechar">×</button>
                </div>
                <p className="tt-dialog-status" role="status" aria-live="polite">{dialog?.loading ? 'Carregando…' : dialog?.error || ''}</p>
                {dialog?.data?.kind === 'session-form' && (
                    <SessionFormContent
                        key={dialog.url}
                        data={dialog.data}
                        onSubmit={(url, body, options) => sendDialogMutation(url, body, {
                            ...options,
                            successMessage: 'Sessão salva.',
                        })}
                        onDelete={(url, body) => sendDialogMutation(url, body || new FormData(), { successMessage: 'Sessão excluída.' })}
                    />
                )}
                {dialog?.data?.kind === 'session-detail' && <SessionDetailContent data={dialog.data} />}
                {dialog?.data?.kind === 'record-form' && (
                    <RecordFormContent
                        key={dialog.url}
                        data={dialog.data}
                        onSubmit={(url, body, options) => sendDialogMutation(url, body, {
                            ...options,
                            successMessage: 'Registro salvo.',
                        })}
                        onDelete={(url, body) => sendDialogMutation(url, body, { successMessage: 'Registro excluído.' })}
                    />
                )}
                {dialog?.data?.kind === 'record-detail' && <RecordDetailContent data={dialog.data} />}
            </dialog>
            {classificationPage && (
                <Classification
                    key={`${classificationPage.section}-${classificationPage.tree?.id || ''}`}
                    initialPage={classificationPage}
                    navigate={navigate}
                    reload={() => navigate(window.location.href, { pushHistory: false })}
                    onNotice={setNotice}
                    navigationError={navigationError}
                    modal
                    onClose={() => window.history.state?.timetrackModal
                        ? window.history.back()
                        : navigate('/timetrack/', { pushHistory: false })}
                />
            )}
        </div>
    );
}
