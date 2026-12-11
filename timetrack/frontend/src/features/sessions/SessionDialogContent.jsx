import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import ConfirmDeleteDialog from '../shared/ConfirmDeleteDialog.jsx';
import { conceptsWithoutDuplicateLabels } from '../shared/classificationDisplay.js';

function getClassification(selectedLabelIds, selectedConceptIds, data) {
    const graphs = new Map();
    (data.label_tree_edges || []).forEach(edge => {
        const treeId = String(edge.tree_id);
        if (!graphs.has(treeId)) graphs.set(treeId, new Map());
        const graph = graphs.get(treeId);
        const sourceId = String(edge.source_label_id);
        if (!graph.has(sourceId)) graph.set(sourceId, []);
        graph.get(sourceId).push({ id: String(edge.related_label_id), name: edge.related_label__name });
    });

    const derivedLabelIds = new Set();
    graphs.forEach(graph => {
        const pending = [...selectedLabelIds];
        const visited = new Set(pending);
        while (pending.length) {
            (graph.get(pending.pop()) || []).forEach(parent => {
                if (visited.has(parent.id)) return;
                visited.add(parent.id);
                derivedLabelIds.add(parent.id);
                pending.push(parent.id);
            });
        }
    });
    selectedLabelIds.forEach(id => derivedLabelIds.delete(id));

    const effectiveLabelIds = new Set([...selectedLabelIds, ...derivedLabelIds]);
    const derivedConcepts = new Map();
    (data.label_concepts || []).forEach(link => {
        if (effectiveLabelIds.has(String(link.label_id))) {
            derivedConcepts.set(String(link.concept_id), link['concept__name']);
        }
    });
    selectedConceptIds.forEach(id => derivedConcepts.delete(id));

    const paths = new Map();
    graphs.forEach(graph => {
        selectedLabelIds.forEach(labelId => {
            const walk = (id, ids, names) => {
                const parents = graph.get(id) || [];
                if (!parents.length && ids.length > 1) {
                    const pathIds = [...ids].reverse();
                    paths.set(pathIds.join('/'), [...names].reverse());
                    return;
                }
                parents.forEach(parent => {
                    if (!ids.includes(parent.id)) walk(parent.id, [...ids, parent.id], [...names, parent.name]);
                });
            };
            const label = (data.labels || []).find(item => String(item.id) === labelId);
            if (label) walk(labelId, [labelId], [label.name]);
        });
    });

    return {
        derivedLabelIds,
        derivedConcepts,
        paths: [...paths.values()].sort((a, b) => a.join(' > ').localeCompare(b.join(' > '), 'pt-BR')),
    };
}

function FieldErrors({ errors, name }) {
    return errors?.[name]?.length ? <div className="tt-errors">{errors[name].join(' ')}</div> : null;
}

function renderInlineNotes(text, keyPrefix) {
    return String(text).split(/(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g).map((part, index) => {
        const key = `${keyPrefix}-${index}`;
        const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/i);
        if (link) return <a key={key} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>;
        if (part.startsWith('**') && part.endsWith('**')) return <strong key={key}>{part.slice(2, -2)}</strong>;
        if (part.startsWith('*') && part.endsWith('*')) return <em key={key}>{part.slice(1, -1)}</em>;
        if (part.startsWith('`') && part.endsWith('`')) return <code key={key}>{part.slice(1, -1)}</code>;
        return <Fragment key={key}>{part}</Fragment>;
    });
}

function renderNotes(text) {
    const lines = String(text).split('\n');
    const blocks = [];
    let index = 0;
    while (index < lines.length) {
        if (!lines[index].trim()) { index += 1; continue; }
        if (/^\s*```/.test(lines[index])) {
            index += 1;
            const code = [];
            while (index < lines.length && !/^\s*```/.test(lines[index])) {
                code.push(lines[index]);
                index += 1;
            }
            if (index < lines.length) index += 1;
            blocks.push(<pre key={`note-code-${blocks.length}`}><code>{code.join('\n')}</code></pre>);
            continue;
        }
        const numbered = /^\s*\d+\.\s+/.test(lines[index]);
        if (/^\s*[-*]\s+/.test(lines[index]) || numbered) {
            const items = [];
            const markerPattern = numbered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/;
            while (index < lines.length && markerPattern.test(lines[index])) {
                items.push(<li key={`note-list-${index}`}>{renderInlineNotes(lines[index].replace(markerPattern, ''), `note-list-${index}`)}</li>);
                index += 1;
            }
            const List = numbered ? 'ol' : 'ul';
            blocks.push(<List key={`note-block-${blocks.length}`}>{items}</List>);
            continue;
        }
        const paragraph = [];
        while (index < lines.length && lines[index].trim() && !/^\s*[-*]\s+/.test(lines[index]) && !/^\s*\d+\.\s+/.test(lines[index])) {
            paragraph.push(lines[index]);
            index += 1;
        }
        blocks.push(<p key={`note-block-${blocks.length}`}>{paragraph.map((line, lineIndex) => <Fragment key={lineIndex}>{lineIndex > 0 && <br />}{renderInlineNotes(line, `note-${blocks.length}-${lineIndex}`)}</Fragment>)}</p>);
    }
    return blocks;
}

function formatLegacyDateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    return `${date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })} às ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

function formatSelectedText(textarea, current, update, before, after = '') {
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selection = current.slice(start, end);
    const replacement = `${before}${selection || 'texto'}${after}`;
    const next = `${current.slice(0, start)}${replacement}${current.slice(end)}`;
    update('notes', next);
    requestAnimationFrame(() => {
        textarea.focus();
        const selectionStart = start + before.length;
        textarea.setSelectionRange(selection ? selectionStart : selectionStart, selection ? selectionStart + selection.length : selectionStart + 5);
    });
}

function formatList(textarea, current, update, numbered = false) {
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const lineStart = current.lastIndexOf('\n', start - 1) + 1;
    const nextLine = current.indexOf('\n', end);
    const lineEnd = nextLine === -1 ? current.length : nextLine;
    const selected = current.slice(lineStart, lineEnd);
    const replacement = selected.split('\n').map(line => /^\s*(?:[-*]|\d+\.)\s+/.test(line) ? line : `${numbered ? '1.' : '-'} ${line}`).join('\n');
    const next = `${current.slice(0, lineStart)}${replacement}${current.slice(lineEnd)}`;
    update('notes', next);
    requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(lineStart, lineStart + replacement.length);
    });
}

function insertNoteLink(textarea, current, update) {
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = current.slice(start, end) || 'texto do link';
    let url = window.prompt('Endereço do link (URL):', 'https://');
    if (!url) return;
    url = url.trim();
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    const replacement = `[${selectedText}](${url})`;
    update('notes', `${current.slice(0, start)}${replacement}${current.slice(end)}`);
    requestAnimationFrame(() => {
        textarea.focus();
        const urlStart = start + selectedText.length + 3;
        textarea.setSelectionRange(urlStart, urlStart + url.length);
    });
}

export function SessionDetailContent({ data }) {
    const date = new Date(`${data.occurredOn}T00:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
    const visibleConcepts = conceptsWithoutDuplicateLabels(data.labels, data.concepts);
    return (
        <div className="box-body">
            <dl className="tt-session-details">
                <div><dt>Data</dt><dd>{date}</dd></div>
                {data.originalStart && <div><dt>Início</dt><dd>{formatLegacyDateTime(data.originalStart)}</dd></div>}
                {data.originalEnd && <div><dt>Conclusão</dt><dd>{formatLegacyDateTime(data.originalEnd)}</dd></div>}
                <div><dt>Situação</dt><dd>{data.status}</dd></div>
                <div><dt>Tempo</dt><dd>{data.duration}</dd></div>
                {data.card && <div><dt>Cartão</dt><dd><a href={data.card.url}>{data.card.title}</a></dd></div>}
                {data.notes && <div className="tt-session-detail-wide"><dt>Detalhamento</dt><dd className="tt-session-notes">{renderNotes(data.notes)}</dd></div>}
                <div className="tt-session-detail-wide"><dt>Etiquetas</dt><dd>{data.labels.length ? data.labels.map(item => <span className="tt-label" key={item.id}>{item.name}</span>) : '—'}</dd></div>
                {visibleConcepts.length > 0 && <div className="tt-session-detail-wide"><dt>Conceitos</dt><dd>{visibleConcepts.map(item => <span className="tt-label" key={item.id}>{item.name}</span>)}</dd></div>}
                {data.measurements?.length > 0 && <div className="tt-session-detail-wide"><dt>Medições</dt><dd>{data.measurements.map(item => <span className="tt-label" key={item.id}>{item.metric}: {item.value} {item.unit} ({new Date(`${item.measuredOn}T00:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC' })})</span>)}</dd></div>}
            </dl>
        </div>
    );
}

export default function SessionFormContent({ data, onSubmit, onDelete }) {
    const [values, setValues] = useState(data.values);
    const notesRef = useRef(null);
    const [metricValues, setMetricValues] = useState(Object.fromEntries((data.metrics || []).map(metric => [String(metric.id), metric.value || ''])));
    const [labels, setLabels] = useState(data.labels);
    const [labelResults, setLabelResults] = useState([]);
    const [labelFilter, setLabelFilter] = useState('');
    const [labelSearchBusy, setLabelSearchBusy] = useState(false);
    const [labelSearchError, setLabelSearchError] = useState('');
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
    const [newLabelOpen, setNewLabelOpen] = useState(false);
    const [newLabelName, setNewLabelName] = useState('');
    const [newLabelError, setNewLabelError] = useState('');
    const [creatingLabel, setCreatingLabel] = useState(false);
    const selectedLabelIds = useMemo(() => new Set(values.labels.map(String)), [values.labels]);
    const selectedConceptIds = useMemo(() => new Set(values.concepts.map(String)), [values.concepts]);
    const classification = useMemo(
        () => getClassification(selectedLabelIds, selectedConceptIds, { ...data, labels }),
        [data, labels, selectedLabelIds, selectedConceptIds],
    );
    const activeConceptIds = new Set([...selectedConceptIds, ...classification.derivedConcepts.keys()]);
    const activeLabelIds = new Set([...selectedLabelIds, ...classification.derivedLabelIds]);
    const activeMetrics = (data.metrics || []).filter(metric => metric.previouslyMeasured
        || metric.label_ids.some(id => activeLabelIds.has(String(id)))
        || metric.concept_ids.some(id => activeConceptIds.has(String(id))));
    const csrfToken = document.querySelector('#timetrack-csrf-form [name="csrfmiddlewaretoken"]')?.value;

    useEffect(() => {
        const query = labelFilter.trim();
        if (query.length < 2) {
            setLabelResults([]);
            setLabelSearchBusy(false);
            setLabelSearchError('');
            return undefined;
        }
        setLabelResults([]);
        const controller = new AbortController();
        const timeout = window.setTimeout(async () => {
            setLabelSearchBusy(true);
            setLabelSearchError('');
            try {
                const url = new URL(data.labelSearchUrl || '/timetrack/etiquetas/buscar/', window.location.origin);
                url.searchParams.set('q', query);
                const response = await fetch(url, {
                    credentials: 'same-origin',
                    headers: { Accept: 'application/json' },
                    signal: controller.signal,
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || 'Não foi possível buscar etiquetas.');
                setLabelResults(result.results || []);
                setLabels(current => {
                    const byId = new Map(current.map(label => [String(label.id), label]));
                    (result.results || []).forEach(label => byId.set(String(label.id), label));
                    return [...byId.values()];
                });
            } catch (error) {
                if (error.name !== 'AbortError') setLabelSearchError(error.message || 'Não foi possível buscar etiquetas.');
            } finally {
                if (!controller.signal.aborted) setLabelSearchBusy(false);
            }
        }, 200);
        return () => {
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [data.labelSearchUrl, labelFilter]);

    const update = (field, value) => setValues(current => ({ ...current, [field]: value }));
    const toggleChoice = (field, rawId) => {
        const id = String(rawId);
        const selected = new Set(values[field].map(String));
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        update(field, [...selected]);
    };

    const submit = async event => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setErrors({});
        const formData = new FormData(event.currentTarget);
        const intent = event.nativeEvent.submitter?.value;
        if (intent === 'start_timer') formData.set('action', intent);
        const result = await onSubmit(data.formAction, formData);
        if (!result.ok) setErrors(result.errors || { __all__: [result.error || 'Não foi possível salvar a sessão.'] });
        setSaving(false);
    };

    const createLabel = async event => {
        event.preventDefault();
        if (!newLabelName.trim() || creatingLabel) return;
        setCreatingLabel(true);
        setNewLabelError('');
        const formData = new FormData();
        formData.set('name', newLabelName.trim());
        if (csrfToken) formData.set('csrfmiddlewaretoken', csrfToken);
        const result = await onSubmit(data.quickLabelUrl, formData, { keepDialogOpen: true });
        if (result.ok && result.data?.id && result.data?.name) {
            const created = { id: result.data.id, name: result.data.name };
            setLabels(current => [...current, created].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
            update('labels', [...new Set([...values.labels.map(String), String(created.id)])]);
            setNewLabelName('');
            setNewLabelOpen(false);
        } else {
            const messages = Object.values(result.errors || {}).flat();
            setNewLabelError(messages.join(' ') || result.error || 'Não foi possível criar a etiqueta.');
        }
        setCreatingLabel(false);
    };

    const remove = async () => {
        setSaving(true);
        const result = await onDelete(data.deleteUrl);
        if (!result.ok) setErrors({ __all__: [result.error || 'Não foi possível excluir a sessão.'] });
        else setDeleteConfirmationOpen(false);
        setSaving(false);
    };

    const selectedLabels = [...selectedLabelIds]
        .map(id => labels.find(label => String(label.id) === id))
        .filter(Boolean);

    return (
        <>
        <section className="box box-primary tt-modal-card">
            <div className="box-body">
                <form className="tt-form tt-modal-form" onSubmit={submit}>
                    {data.values.card && <input type="hidden" name="card" value={data.values.card} />}
                    {data.linkedCard && <p className="tt-muted">Vinculada ao cartão “{data.linkedCard.title}”.</p>}
                    <FieldErrors errors={errors} name="card" />
                    {errors.__all__?.length > 0 && <div className="tt-errors">{errors.__all__.join(' ')}</div>}
                    <div className="tt-field tt-field-description">
                        <label htmlFor="session-description">Descrição</label>
                        <textarea id="session-description" className="form-control" name="description" rows="2" required autoFocus value={values.description} onChange={event => update('description', event.target.value)} />
                        <FieldErrors errors={errors} name="description" />
                    </div>
                    <div className="tt-field tt-field-notes">
                        <label htmlFor="session-notes">Anotações</label>
                        <div className="tt-notes-toolbar" role="toolbar" aria-label="Formatação das anotações">
                            <button type="button" className="btn" aria-label="Negrito" title="Negrito" onClick={() => formatSelectedText(notesRef.current, values.notes, update, '**', '**')}><strong>B</strong></button>
                            <button type="button" className="btn" aria-label="Itálico" title="Itálico" onClick={() => formatSelectedText(notesRef.current, values.notes, update, '*', '*')}><em>I</em></button>
                            <button type="button" className="btn" aria-label="Lista com marcadores" title="Lista com marcadores" onClick={() => formatList(notesRef.current, values.notes, update)}>• Lista</button>
                            <button type="button" className="btn" aria-label="Lista numerada" title="Lista numerada" onClick={() => formatList(notesRef.current, values.notes, update, true)}>1. Lista</button>
                            <button type="button" className="btn" aria-label="Inserir link" title="Inserir link" onClick={() => insertNoteLink(notesRef.current, values.notes, update)}>🔗 Link</button>
                        </div>
                        <textarea ref={notesRef} id="session-notes" className="form-control" name="notes" rows="4" value={values.notes} onChange={event => update('notes', event.target.value)} />
                        <FieldErrors errors={errors} name="notes" />
                    </div>
                    <div className="tt-field tt-field-occurred_on">
                        <label htmlFor="session-date">Data</label>
                        <input id="session-date" className="form-control" type="date" name="occurred_on" required value={values.occurred_on} onChange={event => update('occurred_on', event.target.value)} />
                        <FieldErrors errors={errors} name="occurred_on" />
                    </div>
                    {data.includeDuration && (
                        <div className="tt-field tt-field-duration_minutes">
                            <label htmlFor="session-duration">Duração (minutos)</label>
                            <input id="session-duration" className="form-control" type="number" name="duration_minutes" min="0.009" step="0.001" value={values.duration_minutes} onChange={event => update('duration_minutes', event.target.value)} />
                            {data.canStartTimer && <small>Usada no lançamento manual; o cronômetro ignora este valor.</small>}
                            <FieldErrors errors={errors} name="duration_minutes" />
                        </div>
                    )}
                    <div className="tt-field tt-field-labels tt-label-field">
                        <label>Etiquetas</label>
                        <div className="tt-label-picker">
                            <input className="form-control" type="search" placeholder="Digite 2 ou mais caracteres para buscar..." aria-label="Buscar etiquetas" value={labelFilter} onChange={event => setLabelFilter(event.target.value)} />
                            {selectedLabels.length > 0 && <ul className="tt-selected-labels" aria-label="Etiquetas selecionadas">
                                {selectedLabels.map(label => <li key={`selected-${label.id}`}>
                                    <input type="hidden" name="labels" value={label.id} />
                                    <span>{label.name}</span>
                                    <button type="button" aria-label={`Remover etiqueta ${label.name}`} onClick={() => toggleChoice('labels', label.id)}>×</button>
                                </li>)}
                            </ul>}
                            {labelFilter.trim().length >= 2 && <ul id="id_labels" aria-live="polite">
                                {labelResults.map(label => {
                                    const id = String(label.id);
                                    const isDerived = classification.derivedLabelIds.has(id) && !selectedLabelIds.has(id);
                                    return (
                                        <li key={id}>
                                            <label className={`${selectedLabelIds.has(id) ? 'tt-label-choice-selected' : ''}${isDerived ? ' tt-label-choice-derived' : ''}`}>
                                                <input type="checkbox" value={id} checked={selectedLabelIds.has(id)} onChange={() => toggleChoice('labels', id)} />
                                                {label.name}
                                            </label>
                                        </li>
                                    );
                                })}
                            </ul>}
                            {labelFilter.trim().length < 2 && <p className="tt-label-filter-empty">Digite pelo menos 2 caracteres para buscar. As etiquetas selecionadas ficam acima.</p>}
                            {labelSearchBusy && <p className="tt-label-filter-empty" role="status">Buscando etiquetas…</p>}
                            {!labelSearchBusy && labelFilter.trim().length >= 2 && !labelSearchError && labelResults.length === 0 && <p className="tt-label-filter-empty">Nenhuma etiqueta encontrada.</p>}
                            {labelSearchError && <p className="tt-errors" role="alert">{labelSearchError}</p>}
                        </div>
                        <button className="btn tt-add-label" type="button" onClick={() => { setNewLabelError(''); setNewLabelOpen(open => !open); }}>+ Nova etiqueta</button>
                        {newLabelOpen && (
                            <div className="tt-inline-actions">
                                <input className="form-control" aria-label="Nome da nova etiqueta" maxLength="80" autoFocus value={newLabelName} onChange={event => setNewLabelName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') createLabel(event); }} />
                                <button className="btn btn-primary" type="button" onClick={createLabel} disabled={creatingLabel}>{creatingLabel ? 'Criando…' : 'Criar'}</button>
                                <button className="btn" type="button" onClick={() => setNewLabelOpen(false)}>Cancelar</button>
                                {newLabelError && <div className="tt-errors" role="alert">{newLabelError}</div>}
                            </div>
                        )}
                        <FieldErrors errors={errors} name="labels" />
                        {classification.derivedLabelIds.size > 0 && <small>Etiquetas relacionadas aparecem destacadas e são associadas automaticamente.</small>}
                    </div>
                    <div className="tt-field tt-field-concepts tt-label-field">
                        <label>Conceitos</label>
                        <div className="tt-label-picker">
                        <ul id="id_concepts">
                            {data.concepts.map(concept => {
                                const id = String(concept.id);
                                const isDerived = classification.derivedConcepts.has(id) && !selectedConceptIds.has(id);
                                return (
                                    <li key={id}>
                                        <label className={`${selectedConceptIds.has(id) ? 'tt-label-choice-selected' : ''}${isDerived ? ' tt-label-choice-derived' : ''}`}>
                                            <input type="checkbox" name="concepts" value={id} checked={selectedConceptIds.has(id)} onChange={() => toggleChoice('concepts', id)} />
                                            {concept.name}
                                        </label>
                                    </li>
                                );
                            })}
                        </ul>
                        </div>
                        <small>Conceitos escolhidos diretamente. Etiquetas relacionadas também podem associar conceitos automaticamente.</small>
                        <FieldErrors errors={errors} name="concepts" />
                    </div>
                    {activeMetrics.length > 0 && <section className="tt-field tt-metrics-field">
                        <h3>Medições</h3>
                        <p className="tt-muted">As medições serão registradas com a data desta sessão.</p>
                        {activeMetrics.map(metric => <div className="tt-field" key={metric.id}>
                            <label htmlFor={`session-metric-${metric.id}`}>{metric.name} ({metric.unit})</label>
                            <input id={`session-metric-${metric.id}`} className="form-control" type="number" step="any" name={`metric_${metric.id}`} value={metricValues[String(metric.id)] || ''} onChange={event => setMetricValues(current => ({ ...current, [String(metric.id)]: event.target.value }))} />
                            <FieldErrors errors={errors} name={`metric_${metric.id}`} />
                        </div>)}
                    </section>}
                    <section className="tt-tree-explanation" aria-live="polite">
                        <h4>Árvores</h4>
                        {classification.paths.length ? classification.paths.map((path, index) => (
                            <div className="tt-tree-path" key={`${index}-${path.join('/')}`}>{path.join(' › ')}</div>
                        )) : <p className="tt-muted">{selectedLabelIds.size ? 'Nenhuma associação de árvore para as etiquetas selecionadas.' : 'Selecione etiquetas para ver as associações das árvores.'}</p>}
                    </section>
                    <div className="tt-form-actions">
                        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : data.submitLabel}</button>
                        {data.canStartTimer && <button className="btn" type="submit" name="action" value="start_timer" formNoValidate disabled={saving}>{saving ? 'Salvando…' : 'Iniciar cronômetro'}</button>}
                        {data.deleteUrl && <button className="tt-icon-action tt-danger-link" type="button" onClick={() => setDeleteConfirmationOpen(true)} disabled={saving} title="Excluir sessão" aria-label="Excluir sessão"><i className="fa-solid fa-trash" aria-hidden="true" /></button>}
                    </div>
                </form>
            </div>
        </section>
        <ConfirmDeleteDialog open={deleteConfirmationOpen} title="Excluir sessão" description="Esta ação não pode ser desfeita." busy={saving} onCancel={() => setDeleteConfirmationOpen(false)} onConfirm={remove} />
        </>
    );
}
