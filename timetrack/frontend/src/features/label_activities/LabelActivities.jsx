import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SessionFormContent, { SessionDetailContent } from '../sessions/SessionDialogContent.jsx';
import { conceptsWithoutDuplicateLabels } from '../shared/classificationDisplay.js';

const formatDuration = seconds => {
    const minutes = Math.floor(Math.max(0, seconds) / 60);
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`;
};
const formatDate = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
const truncate = (text, limit = 180) => {
    const preview = (text || '').replace(/```[\s\S]*?```/g, ' Trecho de código ').replace(/`([^`]+)`/g, '$1').replace(/\s+/g, ' ').trim();
    const characters = Array.from(preview);
    return characters.length > limit ? `${characters.slice(0, limit - 1).join('')}…` : preview;
};

export default function LabelActivities({ initialPage }) {
    const [selectedId, setSelectedId] = useState(String(initialPage.selectedLabelId || ''));
    const [data, setData] = useState({ labels: [], entries: [], selectedLabel: null, pagination: null });
    const [search, setSearch] = useState('');
    const [sort, setSort] = useState('name');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [dialog, setDialog] = useState(null);
    const [dialogBusy, setDialogBusy] = useState(false);
    const requestRef = useRef(null);
    const dialogRef = useRef(null);
    const csrf = document.querySelector('#timetrack-csrf-form [name="csrfmiddlewaretoken"]')?.value;

    const load = useCallback(async (labelId, pageNumber = 1) => {
        requestRef.current?.abort();
        const controller = new AbortController();
        requestRef.current = controller;
        setLoading(true);
        setError('');
        try {
            const url = new URL(initialPage.apiUrl, window.location.origin);
            if (labelId) url.searchParams.set('label_id', labelId);
            if (pageNumber > 1) url.searchParams.set('page', pageNumber);
            const response = await fetch(url, {
                credentials: 'same-origin',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Não foi possível carregar as atividades.');
            setData(result);
            const target = new URL(window.location.href);
            if (labelId) target.searchParams.set('label', labelId);
            else target.searchParams.delete('label');
            window.history.replaceState(window.history.state, '', `${target.pathname}${target.search}${target.hash}`);
        } catch (loadError) {
            if (loadError.name !== 'AbortError') setError(loadError.message || 'Não foi possível carregar as atividades.');
        } finally {
            if (requestRef.current === controller) {
                requestRef.current = null;
                setLoading(false);
            }
        }
    }, [initialPage.apiUrl]);

    useEffect(() => {
        load(String(initialPage.selectedLabelId || ''), 1);
        return () => requestRef.current?.abort();
    }, [initialPage.selectedLabelId, load]);

    useEffect(() => {
        if (dialog && dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
        if (!dialog && dialogRef.current?.open) dialogRef.current.close();
    }, [dialog]);

    const visibleLabels = useMemo(() => {
        const query = search.trim().toLocaleLowerCase('pt-BR');
        const filtered = data.labels.filter(label => label.name.toLocaleLowerCase('pt-BR').includes(query));
        if (sort === 'usage') {
            return [...filtered].sort((a, b) => b.sessionCount - a.sessionCount
                || a.name.localeCompare(b.name, 'pt-BR'));
        }
        return filtered;
    }, [data.labels, search, sort]);

    const selectLabel = id => {
        const value = String(id);
        setSelectedId(value);
        load(value, 1);
    };

    const openDialog = async (entry, kind) => {
        const url = kind === 'session-detail' ? entry.urls.detail
            : kind === 'session-form' ? entry.urls.edit : entry.urls.duplicate;
        setDialog({ kind, entry, url, loading: true, data: null, error: '' });
        try {
            const response = await fetch(url, {
                credentials: 'same-origin',
                headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
            });
            const result = await response.json();
            if (!response.ok || response.redirected) throw new Error(result.error || 'Não foi possível abrir a sessão.');
            setDialog(current => current?.url === url
                ? { ...current, kind: result.kind || kind, loading: false, data: result }
                : current);
        } catch (dialogError) {
            setDialog(current => current?.url === url
                ? { ...current, loading: false, error: dialogError.message || 'Não foi possível abrir a sessão.' }
                : current);
        }
    };

    const sendMutation = async (url, body, options = {}) => {
        setDialogBusy(true);
        try {
            if (csrf && !body.has('csrfmiddlewaretoken')) body.set('csrfmiddlewaretoken', csrf);
            const response = await fetch(url, {
                method: 'POST',
                body,
                credentials: 'same-origin',
                headers: { 'X-Requested-With': 'XMLHttpRequest', ...(csrf ? { 'X-CSRFToken': csrf } : {}) },
            });
            const result = await response.json();
            if (response.redirected) throw new Error('Sua sessão expirou. Atualize a página e entre novamente.');
            if (!response.ok) {
                const errors = Object.fromEntries(Object.entries(result.errors || {}).map(([field, messages]) => [
                    field, messages.map(item => typeof item === 'string' ? item : item.message),
                ]));
                return { ok: false, errors, error: Object.values(errors).flat().join(' ') || result.error };
            }
            if (options.keepDialogOpen) return { ok: true, data: result };
            setDialog(null);
            await load(selectedId, data.pagination?.page || 1);
            return { ok: true, data: result };
        } catch (mutationError) {
            return { ok: false, error: mutationError.message || 'Não foi possível salvar a sessão.' };
        } finally {
            setDialogBusy(false);
        }
    };

    return <main className="tt-page tt-label-activities-page" aria-busy={loading}>
        <nav className="tt-analysis-nav">
            <a className="btn" href={initialPage.urls.week}>Visão semanal</a>
            <a className="btn" href={initialPage.urls.analytics}>Análises</a>
            <span>Atividades por etiqueta</span>
        </nav>
        <div className="tt-heading">
            <div><p className="tt-eyebrow">TIMETRACK</p><h1>Atividades por etiqueta</h1>
                <p>Revise as sessões importadas, ajuste etiquetas e prepare associações entre elas.</p></div>
            <div className="tt-actions">
                <a className="btn" href={initialPage.urls.labels}>Gerenciar etiquetas</a>
                <a className="btn btn-primary" href={initialPage.urls.trees}>Árvores de etiquetas</a>
            </div>
        </div>
        {error && <div className="tt-message" role="alert">{error}</div>}
        <div className="tt-label-activities-grid">
            <aside className="tt-panel tt-label-activities-sidebar">
                <div className="tt-label-activities-heading"><h2>Etiquetas ({data.labels.length})</h2><span>{visibleLabels.length} encontradas</span></div>
                <input className="form-control" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar etiqueta…" aria-label="Buscar etiqueta" />
                <label className="tt-label-activities-sort">Ordenar por
                    <select className="form-control" value={sort} onChange={event => setSort(event.target.value)}>
                        <option value="name">Nome</option><option value="usage">Mais sessões</option>
                    </select>
                </label>
                <div className="tt-label-activities-list" role="listbox" aria-label="Etiquetas">
                    {visibleLabels.map(label => <button
                        type="button" role="option" aria-selected={selectedId === String(label.id)}
                        className={`tt-label-activities-option${selectedId === String(label.id) ? ' is-active' : ''}`}
                        key={label.id} onClick={() => selectLabel(label.id)}>
                        <span className="tt-label-activities-option-name">{label.name}</span>
                        <span>{label.sessionCount} · {formatDuration(label.durationSeconds)}</span>
                    </button>)}
                    {!visibleLabels.length && <p className="tt-muted">Nenhuma etiqueta encontrada.</p>}
                </div>
            </aside>
            <section className="tt-panel tt-label-activities-content">
                {!data.selectedLabel ? <div className="tt-label-activities-empty"><h2>Escolha uma etiqueta</h2><p>Veja quais sessões receberam essa etiqueta, confira seus detalhes e ajuste a classificação.</p></div> : <>
                    <div className="tt-label-activities-heading"><div><p className="tt-eyebrow">ETIQUETA</p><h2>{data.selectedLabel.name}</h2>
                        <p>{data.selectedLabel.sessionCount} sessões · {formatDuration(data.selectedLabel.durationSeconds)}</p></div>
                        <a className="btn" href={data.selectedLabel.analyticsUrl}>Abrir análise por período</a>
                    </div>
                    {data.entries.length ? <div className="tt-label-activity-list">{data.entries.map(entry => <article className="tt-label-activity-row" key={entry.id}>
                        <div className="tt-label-activity-main"><time dateTime={entry.occurredOn}>{formatDate(entry.occurredOn)}</time><strong>{entry.description}</strong>
                            {entry.notes && <p>{truncate(entry.notes)}</p>}
                            <div className="tt-label-activity-tags">{entry.labels.map(label => <span className={`tt-label${label.id === data.selectedLabel.id ? ' is-current' : ''}`} key={label.id}>{label.name}</span>)}{conceptsWithoutDuplicateLabels(entry.labels, entry.concepts).map(concept => <span className="tt-label tt-concept-tag" key={`concept-${concept.id}`}>{concept.name}</span>)}</div>
                        </div>
                        <div className="tt-label-activity-meta"><span>{entry.durationLabel}</span>
                            <button className="tt-icon-action" type="button" onClick={() => openDialog(entry, 'session-detail')} aria-label={`Ver ${entry.description}`} title="Ver sessão"><i className="fa-solid fa-file-lines" aria-hidden="true" /></button>
                            <button className="tt-icon-action" type="button" onClick={() => openDialog(entry, 'session-form')} aria-label={`Editar ${entry.description}`} title="Editar sessão"><i className="fa-solid fa-pen-to-square" aria-hidden="true" /></button>
                        </div>
                    </article>)}</div> : <p className="tt-empty-inline">Nenhuma sessão tem esta etiqueta diretamente.</p>}
                    {data.pagination?.pages > 1 && <nav className="tt-label-activities-pagination" aria-label="Paginação das sessões">
                        <button className="btn" disabled={!data.pagination.hasPrevious || loading} onClick={() => load(selectedId, data.pagination.previousPage)}>Anterior</button>
                        <span>Página {data.pagination.page} de {data.pagination.pages} · {data.pagination.total} sessões</span>
                        <button className="btn" disabled={!data.pagination.hasNext || loading} onClick={() => load(selectedId, data.pagination.nextPage)}>Próxima</button>
                    </nav>}
                </>}
            </section>
        </div>
        <dialog ref={dialogRef} className={`tt-dialog tt-action-dialog tt-label-activity-dialog${dialog?.data?.kind === 'session-detail' ? ' tt-session-detail-dialog' : ''}`} onCancel={event => { event.preventDefault(); setDialog(null); }}>
            <div className="tt-dialog-heading"><h2>{dialog?.data?.title || (dialog?.kind === 'session-detail' ? 'Detalhe da sessão' : 'Sessão')}</h2><button className="tt-dialog-close" type="button" onClick={() => setDialog(null)} aria-label="Fechar">×</button></div>
            <p className="tt-dialog-status" role="status" aria-live="polite">{dialog?.loading ? 'Carregando…' : dialog?.error || ''}</p>
            {dialog?.data?.kind === 'session-detail' && <><SessionDetailContent data={dialog.data} /><div className="tt-form-actions"><button className="btn btn-primary" onClick={() => openDialog(dialog.entry, 'session-form')}>Editar sessão</button></div></>}
            {dialog?.data?.kind === 'session-form' && <SessionFormContent key={dialog.url} data={dialog.data}
                onSubmit={(url, body, options) => sendMutation(url, body, options)}
                onDelete={url => sendMutation(url, new FormData())} />}
        </dialog>
        {dialogBusy && <span className="tt-sr-only" role="status">Salvando sessão…</span>}
    </main>;
}
