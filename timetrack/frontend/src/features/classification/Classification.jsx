import { useEffect, useRef, useState } from 'react';
import ConfirmDeleteDialog from '../shared/ConfirmDeleteDialog.jsx';

function TreeNodes({ nodes }) {
    return <ul>{nodes.map(node => <li key={node.id}><span className="tt-tree-node">{node.name}</span>{node.children.length > 0 && <TreeNodes nodes={node.children} />}</li>)}</ul>;
}

export default function Classification({ initialPage, navigate, reload, onNotice, navigationError, modal = false, onClose }) {
    const [page, setPage] = useState(initialPage);
    const [dialog, setDialog] = useState(null);
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [deleteConfirmation, setDeleteConfirmation] = useState(null);
    const [deleteError, setDeleteError] = useState('');
    const ref = useRef(null);
    const modalRef = useRef(null);
    const csrf = document.querySelector('#timetrack-csrf-form [name="csrfmiddlewaretoken"]')?.value;
    useEffect(() => setPage(initialPage), [initialPage]);
    useEffect(() => { if (dialog && ref.current && !ref.current.open) ref.current.showModal(); if (!dialog && ref.current?.open) ref.current.close(); }, [dialog]);
    useEffect(() => {
        if (modal && modalRef.current && !modalRef.current.open) modalRef.current.showModal();
    }, [modal]);

    const openForm = (item = null) => {
        const section = page.section === 'tree-detail' ? 'trees' : page.section;
        setErrors({});
        setDialog({ section, item, values: {
            name: item?.name || '', unit: item?.unit || '', description: item?.description || '',
            labels: (item?.labels || []).map(label => String(label.id)),
            concepts: (item?.concepts || []).map(concept => String(concept.id)),
        }});
    };
    const post = async (fields, nextUrl = null) => {
        const body = new FormData();
        Object.entries(fields).forEach(([key, value]) => Array.isArray(value) ? value.forEach(item => body.append(key, item)) : body.set(key, value ?? ''));
        if (csrf) body.set('csrfmiddlewaretoken', csrf);
        const response = await fetch(page.apiUrl || '/timetrack/spa/classificacao/', { method: 'POST', body, credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', ...(csrf ? { 'X-CSRFToken': csrf } : {}) } });
        if (response.redirected) throw new Error('Sua sessão expirou. Atualize a página e entre novamente.');
        const responseText = await response.text();
        let result;
        try {
            result = JSON.parse(responseText);
        } catch {
            throw new Error(`O servidor respondeu com HTTP ${response.status} em vez de JSON. Atualize a página e tente novamente.`);
        }
        if (!response.ok) {
            const normalized = Object.fromEntries(Object.entries(result.errors || {}).map(([key, val]) => [key, val.map(error => typeof error === 'string' ? error : error.message)]));
            setErrors(normalized); throw new Error(Object.values(normalized).flat().join(' ') || result.error || 'Não foi possível salvar.');
        }
        setDialog(null); onNotice('Alterações salvas.');
        if (nextUrl) await navigate(nextUrl); else await reload();
    };
    const submit = async event => {
        event.preventDefault(); if (busy) return; setBusy(true); setErrors({});
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        fields.section = dialog.section; fields.action = dialog.item ? 'update' : 'create';
        if (dialog.item) fields.id = dialog.item.id;
        const formData = new FormData(event.currentTarget);
        if (dialog.section === 'concepts' || dialog.section === 'metrics') fields.labels = formData.getAll('labels');
        if (dialog.section === 'metrics') fields.concepts = formData.getAll('concepts');
        try { await post(fields); } catch {} finally { setBusy(false); }
    };
    const confirmDelete = async () => {
        if (!deleteConfirmation || busy) return;
        setBusy(true); setDeleteError('');
        try {
            if (deleteConfirmation.kind === 'relation') {
                await post({ section: 'tree-detail', action: 'relation-delete', id: page.tree.id, relation_id: deleteConfirmation.item.id });
            } else {
                await post({ section: page.section === 'tree-detail' ? 'trees' : page.section, action: 'delete', id: deleteConfirmation.item.id }, page.section === 'tree-detail' ? page.backUrl : null);
            }
            setDeleteConfirmation(null);
        } catch (error) {
            setDeleteError(error.message || 'Não foi possível excluir.');
        } finally {
            setBusy(false);
        }
    };
    const addRelation = async event => {
        event.preventDefault(); setBusy(true); setErrors({});
        const fields = Object.fromEntries(new FormData(event.currentTarget)); fields.section = 'tree-detail'; fields.action = 'relation-add'; fields.id = page.tree.id;
        try { await post(fields); } catch {} finally { setBusy(false); }
    };
    const backUrl = page.section === 'tree-detail' ? page.backUrl : '/timetrack/';

    const activeSection = page.section === 'tree-detail' ? 'trees' : page.section;
    const classificationTabs = [
        { key: 'labels', label: 'Etiquetas' },
        { key: 'concepts', label: 'Conceitos' },
        { key: 'metrics', label: 'Métricas' },
        { key: 'trees', label: 'Árvores de etiquetas' },
    ];
    const content = <div className="tt-page">
        <nav className="tt-classification-tabs" aria-label="Seções da classificação">
            {classificationTabs.map(tab => <button
                className={activeSection === tab.key ? 'is-active' : ''}
                type="button"
                key={tab.key}
                aria-current={activeSection === tab.key ? 'page' : undefined}
                onClick={() => navigate(page.navigationUrls[tab.key])}
            >{tab.label}</button>)}
        </nav>
        <div className="tt-heading"><div><p className="tt-eyebrow">REGISTRO DE TEMPO</p><h1>{page.title}</h1>{page.description && <p>{page.description}</p>}</div><div className="tt-actions"><button className="btn" onClick={() => modal && page.section !== 'tree-detail' ? onClose?.() : navigate(backUrl)}>Voltar</button>{page.section === 'labels' && <a className="btn" href={page.navigationUrls.labelActivities}>Atividades por etiqueta</a>}{page.section !== 'tree-detail' && <button className="btn btn-primary" onClick={() => openForm()}><i className="fa-solid fa-plus" aria-hidden="true" /> Novo {page.section === 'labels' ? 'etiqueta' : page.section === 'concepts' ? 'conceito' : page.section === 'metrics' ? 'métrica' : 'árvore'}</button>}{page.section === 'tree-detail' && <><button className="tt-icon-action" title="Editar árvore" aria-label="Editar árvore" onClick={() => openForm(page.tree)}><i className="fa-solid fa-pen-to-square" aria-hidden="true" /></button><button className="tt-icon-action tt-danger-link" title="Excluir árvore" aria-label="Excluir árvore" onClick={() => setDeleteConfirmation({ kind: 'item', item: page.tree })}><i className="fa-solid fa-trash" aria-hidden="true" /></button></>}</div></div>
        {navigationError && <div className="tt-message" role="alert">{navigationError}</div>}
        {page.section === 'tree-detail' ? <>
            <section className="box box-primary summary-box tt-tree-visual-panel"><div className="box-header with-border"><h3 className="box-title">Organograma de etiquetas</h3></div><div className="box-body">{page.branches.length ? <div className="tt-tree-visual"><div className="tt-tree-caption"><h2>Ramificações</h2><p>As etiquetas abrangentes ficam no topo.</p></div><div className="tt-tree-root-list"><TreeNodes nodes={page.branches} /></div></div> : <p className="tt-empty-inline">Adicione associações para visualizar as ramificações.</p>}</div></section>
            <section className="box box-primary summary-box"><div className="box-header with-border"><h3 className="box-title">Adicionar associação</h3></div><div className="box-body"><form className="tt-form" onSubmit={addRelation}><div className="tt-field"><label>Etiqueta específica</label><select className="form-control" name="source_label" required><option value="">Selecione</option>{page.labels.map(label => <option value={label.id} key={label.id}>{label.name}</option>)}</select></div><div className="tt-field"><label>Etiqueta abrangente adicionada</label><select className="form-control" name="related_label" required><option value="">Selecione</option>{page.labels.map(label => <option value={label.id} key={label.id}>{label.name}</option>)}</select></div>{errors.__all__ && <div className="tt-errors">{errors.__all__.join(' ')}</div>}<div className="tt-form-actions"><button className="btn btn-primary" disabled={busy}>Adicionar associação</button></div></form></div></section>
            <section className="tt-panel"><h2>Associações</h2>{page.relations.length ? <div className="tt-label-list">{page.relations.map(relation => <div className="tt-label-row" key={relation.id}><span><span className="tt-label">{relation.source.name}</span> → <span className="tt-label">{relation.related.name}</span></span><button className="tt-icon-action tt-danger-link" title="Remover associação" aria-label="Remover associação" onClick={() => setDeleteConfirmation({ kind: 'relation', item: relation })}><i className="fa-solid fa-trash" aria-hidden="true" /></button></div>)}</div> : <p className="tt-empty-inline">Nenhuma associação nesta árvore.</p>}</section>
        </> : <section className="tt-panel tt-classification-list-panel">{page.items.length ? <div className="tt-label-list">{page.items.map(item => <div className="tt-label-row" key={item.id}><div>{page.section === 'labels' ? <span className="tt-label">{item.name}</span> : <><strong>{page.section === 'trees' ? <button className="tt-text-link" onClick={() => navigate(item.detailUrl)}>{item.name}</button> : item.name}</strong>{item.unit && <span className="tt-label">{item.unit}</span>}{item.description && <p>{item.description}</p>}{(page.section === 'concepts' || page.section === 'metrics') && <div>{[...(item.labels || []), ...(item.concepts || [])].length ? [...(item.labels || []), ...(item.concepts || [])].map(link => <span className="tt-label" key={`${item.id}-${link.id}-${link.name}`}>{link.name}</span>) : <span className="tt-muted">Sem associações</span>}</div>}{page.section === 'trees' && <span className="tt-muted">{item.relationCount} relações</span>}</>}</div><div className="tt-inline-actions">{item.editable === false ? <span className="tt-muted">Compartilhada pelo Boards</span> : <><button className="tt-icon-action" title="Editar" aria-label={`Editar ${item.name}`} onClick={() => openForm(item)}><i className="fa-solid fa-pen-to-square" aria-hidden="true" /></button><button className="tt-icon-action tt-danger-link" title="Excluir" aria-label={`Excluir ${item.name}`} onClick={() => setDeleteConfirmation({ kind: 'item', item })}><i className="fa-solid fa-trash" aria-hidden="true" /></button></>}</div></div>)}</div> : <p className="tt-empty-inline">Nenhum item cadastrado.</p>}</section>}
        <dialog className="tt-dialog tt-action-dialog" ref={ref} onCancel={e => { e.preventDefault(); setDialog(null); }} onClick={e => { if (e.target === e.currentTarget) setDialog(null); }}><div className="tt-dialog-heading"><h2>{dialog?.item ? 'Editar' : 'Novo'} {dialog?.section === 'labels' ? 'etiqueta' : dialog?.section === 'concepts' ? 'conceito' : dialog?.section === 'metrics' ? 'métrica' : 'árvore'}</h2><button className="tt-dialog-close" onClick={() => setDialog(null)}>×</button></div>{dialog && <form className="tt-form tt-dialog-form" onSubmit={submit}><div className="tt-field"><label>Nome</label><input className="form-control" name="name" maxLength={dialog.section === 'labels' ? 80 : 120} required autoFocus defaultValue={dialog.values.name} />{errors.name && <div className="tt-errors">{errors.name.join(' ')}</div>}</div>{dialog.section !== 'labels' && <>{dialog.section === 'metrics' && <div className="tt-field"><label>Unidade de medida</label><input className="form-control" name="unit" maxLength="40" required defaultValue={dialog.values.unit} />{errors.unit && <div className="tt-errors">{errors.unit.join(' ')}</div>}</div>}<div className="tt-field"><label>Descrição</label><textarea className="form-control" name="description" rows="3" defaultValue={dialog.values.description} />{errors.description && <div className="tt-errors">{errors.description.join(' ')}</div>}</div>{(dialog.section === 'concepts' || dialog.section === 'metrics') && <div className="tt-field tt-label-field"><label>{dialog.section === 'concepts' ? 'Etiquetas abrangentes' : 'Etiquetas associadas'}</label><ul>{(page.labels || []).map(label => <li key={label.id}><label><input type="checkbox" name="labels" value={label.id} defaultChecked={dialog.values.labels.includes(String(label.id))} />{label.name}</label></li>)}</ul>{errors.labels && <div className="tt-errors">{errors.labels.join(' ')}</div>}</div>}{dialog.section === 'metrics' && <div className="tt-field tt-label-field"><label>Conceitos associados</label><ul>{(page.concepts || []).map(concept => <li key={concept.id}><label><input type="checkbox" name="concepts" value={concept.id} defaultChecked={dialog.values.concepts.includes(String(concept.id))} />{concept.name}</label></li>)}</ul>{errors.concepts && <div className="tt-errors">{errors.concepts.join(' ')}</div>}</div>}</>}{errors.__all__ && <div className="tt-errors">{errors.__all__.join(' ')}</div>}<div className="tt-form-actions"><button className="btn btn-primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar'}</button><button className="btn" type="button" onClick={() => setDialog(null)}>Cancelar</button></div></form>}</dialog>
        <ConfirmDeleteDialog open={Boolean(deleteConfirmation)} title={deleteConfirmation?.kind === 'relation' ? 'Remover associação' : `Excluir ${page.section === 'labels' ? 'etiqueta' : page.section === 'concepts' ? 'conceito' : page.section === 'metrics' ? 'métrica' : 'árvore'}`} description={deleteError || `Confirma a exclusão de “${deleteConfirmation?.item?.name || `${deleteConfirmation?.item?.source?.name} → ${deleteConfirmation?.item?.related?.name}`}”? Esta ação não pode ser desfeita.`} busy={busy} onCancel={() => { setDeleteConfirmation(null); setDeleteError(''); }} onConfirm={confirmDelete} />
    </div>;
    if (!modal) return content;
    return <dialog className="tt-dialog tt-classification-dialog" ref={modalRef} aria-label={page.title}
        onCancel={event => { event.preventDefault(); onClose?.(); }}
        onClick={event => { if (event.target === event.currentTarget) onClose?.(); }}>
        <div className="tt-dialog-heading"><span>Timetrack</span><button className="tt-dialog-close" type="button" onClick={() => onClose?.()} aria-label="Fechar">×</button></div>
        {content}
    </dialog>;
}
